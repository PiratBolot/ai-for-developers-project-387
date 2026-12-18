package ru.piratbolot.ai.calendar

import com.jayway.jsonpath.JsonPath
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.http.MediaType
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.put

/**
 * Интеграционные тесты операций `/public/v1/availability` (ADR-0002, ADR-0005):
 * проверяются коды ответов, Content-Type и тела по единому конверту ошибок.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration::class)
class AvailabilityApiTest {
    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var jdbcClient: JdbcClient

    @BeforeEach
    fun resetAvailability() {
        // Сброс к состоянию seed'а (003-availability.yaml): Пн–Пт 09:00–17:00, Europe/Moscow
        jdbcClient.sql("DELETE FROM availability_interval").update()
        jdbcClient.sql("UPDATE availability_settings SET timezone = 'Europe/Moscow'").update()
        jdbcClient
            .sql(
                """
                INSERT INTO availability_interval (day_of_week, start_minute, end_minute)
                SELECT day, 540, 1020
                FROM generate_series(1, 5) AS d(day)
                """.trimIndent(),
            ).update()
    }

    @Test
    fun `GET returns seeded week Mon-Fri 09-17 Europe-Moscow with all seven days`() {
        mockMvc
            .get("/public/v1/availability")
            .andExpect {
                status { isOk() }
                content { contentTypeCompatibleWith("application/json") }
                content { json(seededWeek(), strict = true) }
            }
    }

    @Test
    fun `PUT replaces the whole week and returns the canonical body sorted by start`() {
        val content =
            week(
                timezone = "Europe/Berlin",
                monday = """[{"start": "13:00", "end": "18:00"}, {"start": "09:00", "end": "12:00"}]""",
                friday = """[{"start": "23:00", "end": "24:00"}]""",
            )
        val response = putJson(content)
        assertEquals(200, response.status)
        val body = response.contentAsString
        assertEquals("Europe/Berlin", JsonPath.read<String>(body, "$.timezone"))
        assertEquals(listOf("09:00", "13:00"), JsonPath.read<List<String>>(body, "$.monday[*].start"))
        assertEquals("12:00", JsonPath.read<String>(body, "$.monday[0].end"))
        assertEquals("24:00", JsonPath.read<String>(body, "$.friday[0].end"))

        // GET возвращает то же сохранённое каноническое тело
        mockMvc
            .get("/public/v1/availability")
            .andExpect {
                status { isOk() }
                content { json(body, strict = true) }
            }
    }

    @Test
    fun `PUT accepts touching intervals, empty days and midnight as end`() {
        val content =
            week(
                monday = """[{"start": "09:00", "end": "10:00"}, {"start": "10:00", "end": "11:00"}]""",
                friday = """[{"start": "23:00", "end": "24:00"}]""",
            )
        assertEquals(200, putJson(content).status)
    }

    @Test
    fun `PUT accepts a completely empty week`() {
        val response = putJson(week())
        assertEquals(200, response.status)
        mockMvc
            .get("/public/v1/availability")
            .andExpect {
                status { isOk() }
                content { json(week(), strict = true) }
            }
    }

    @Test
    fun `PUT returns 400 with per-field details for invalid weeks`() {
        val cases: Map<String, String> =
            mapOf(
                // Пересечение интервалов одного дня
                week(monday = """[{"start": "09:00", "end": "12:00"}, {"start": "11:00", "end": "13:00"}]""") to "monday[1]",
                week(monday = """[{"start": "09:00", "end": "12:00"}, {"start": "10:00", "end": "11:00"}]""") to "monday[1]",
                // Границы: конец раньше или равен началу
                week(monday = """[{"start": "12:00", "end": "11:00"}]""") to "monday[0]",
                week(monday = """[{"start": "09:00", "end": "09:00"}]""") to "monday[0]",
                // «24:00» допустима только как конец
                week(monday = """[{"start": "24:00", "end": "24:00"}]""") to "monday[0].start",
                // Границы вне формата «HH:MM»
                week(monday = """[{"start": "09:00", "end": "24:01"}]""") to "monday[0].end",
                week(monday = """[{"start": "9:00", "end": "17:00"}]""") to "monday[0].start",
                week(monday = """[{"start": "09:60", "end": "17:00"}]""") to "monday[0].start",
                week(monday = """[{"start": "", "end": "17:00"}]""") to "monday[0].start",
                // Кривая IANA-строка Пояса календаря
                week(timezone = "Mars/Phobos") to "timezone",
                week(timezone = "") to "timezone",
                // День-ключ со значением null — тот же отказ, что и отсутствие
                week(tuesday = "null") to "tuesday",
            )
        for ((content, field) in cases) {
            val response = putJson(content)
            assertEquals(400, response.status, "Ожидался 400 для: $content")
            assertErrorEnvelope(response)
            val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
            assertTrue(field in fields, "Ожидалось '$field' в errors[] для: $content")
        }
    }

    @Test
    fun `PUT returns 400 when a day is missing from the week`() {
        val content =
            """
            {
              "timezone": "Europe/Moscow",
              "monday": [],
              "wednesday": [],
              "thursday": [],
              "friday": [],
              "saturday": [],
              "sunday": []
            }
            """.trimIndent()
        val response = putJson(content)
        assertEquals(400, response.status)
        assertErrorEnvelope(response)
        val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
        assertTrue("tuesday" in fields, "Ожидалось 'tuesday' в errors[] для: $content")
    }

    @Test
    fun `PUT returns 400 envelope for malformed JSON`() {
        val response = putJson("{ not json")
        assertEquals(400, response.status)
        assertErrorEnvelope(response)
    }

    @Test
    fun `PUT keeps the previous week when the new week is invalid`() {
        val response =
            putJson(week(monday = """[{"start": "09:00", "end": "12:00"}, {"start": "11:00", "end": "13:00"}]"""))
        assertEquals(400, response.status)
        mockMvc
            .get("/public/v1/availability")
            .andExpect {
                status { isOk() }
                content { json(seededWeek(), strict = true) }
            }
    }

    /** Канонический seed (003-availability.yaml): Пн–Пт 09:00–17:00, сб и вс пустые. */
    private fun seededWeek(): String =
        week(
            monday = """[{"start": "09:00", "end": "17:00"}]""",
            tuesday = """[{"start": "09:00", "end": "17:00"}]""",
            wednesday = """[{"start": "09:00", "end": "17:00"}]""",
            thursday = """[{"start": "09:00", "end": "17:00"}]""",
            friday = """[{"start": "09:00", "end": "17:00"}]""",
        )

    private fun week(
        timezone: String = "Europe/Moscow",
        monday: String = "[]",
        tuesday: String = "[]",
        wednesday: String = "[]",
        thursday: String = "[]",
        friday: String = "[]",
        saturday: String = "[]",
        sunday: String = "[]",
    ): String =
        """
        {"timezone": "$timezone", "monday": $monday, "tuesday": $tuesday, "wednesday": $wednesday, "thursday": $thursday, "friday": $friday, "saturday": $saturday, "sunday": $sunday}
        """.trimIndent()

    private fun putJson(content: String): MockHttpServletResponse =
        mockMvc
            .put("/public/v1/availability") {
                contentType = MediaType.APPLICATION_JSON
                this.content = content
            }.andReturn()
            .response

    private fun assertErrorEnvelope(response: MockHttpServletResponse) {
        val contentType = response.contentType ?: ""
        assertTrue(
            contentType.startsWith("application/json"),
            "Ожидался application/json, получен $contentType",
        )
        val code: String = JsonPath.read(response.contentAsString, "$.code")
        assertTrue(code.isNotEmpty())
        val message: String = JsonPath.read(response.contentAsString, "$.message")
        assertTrue(message.isNotEmpty())
    }
}
