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
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.test.context.bean.override.convention.TestBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID

/**
 * Интеграционные тесты выдачи Слотов `GET /public/v1/meeting-types/{typeId}/slots`
 * (ADR-0001, ADR-0004, ADR-0005): коды ответов, Content-Type и тела по единому
 * конверту ошибок. Часы зафиксированы: 2026-12-07T10:30:45Z — понедельник,
 * 13:30 по Europe/Moscow (seed 003-availability.yaml: Пн–Пт 09:00–17:00).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration::class)
class SlotsApiTest {
    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var jdbcClient: JdbcClient

    /** Фиксированные часы вместо системных — детерминированное «сейчас» (ADR-0004). */
    @TestBean
    private lateinit var clock: Clock

    companion object {
        /** 13:30:45 по Europe/Moscow — с секундами, чтобы проверить усечение до минуты. */
        @JvmStatic
        fun clock(): Clock = Clock.fixed(Instant.parse("2026-12-07T10:30:45Z"), ZoneOffset.UTC)
    }

    private val hourTypeId: UUID = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000060")
    private val halfHourTypeId: UUID = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000030")

    @BeforeEach
    fun resetData() {
        jdbcClient.sql("DELETE FROM meeting_type").update()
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
        insertMeetingType(hourTypeId, "Разбор кода", 60)
        insertMeetingType(halfHourTypeId, "Вводная встреча", 30)
    }

    @Test
    fun `GET returns ascending free starts computed from availability minus past`() {
        // Понедельник 2026-12-07: окно 09:00–17:00, часовой шаг стартов;
        // «сейчас» — 13:30 Europe/Moscow: старты до 13:00 прошли
        val response = getSlots("$hourTypeId", "2026-12-07")

        assertEquals(200, response.status)
        assertEquals("2026-12-07", JsonPath.read(response.contentAsString, "$.date"))
        assertEquals("Europe/Moscow", JsonPath.read(response.contentAsString, "$.timezone"))
        assertEquals(
            listOf("14:00", "15:00", "16:00"),
            JsonPath.read(response.contentAsString, "$.starts"),
        )
    }

    @Test
    fun `GET offers the start exactly now - server clock truncated to the minute`() {
        // ADR-0004: «сейчас» усечено до минуты (13:30 = 10:30Z), хотя сырые
        // часы показывают 10:30:45Z — старт «ровно сейчас» предлагается
        val response = getSlots("$halfHourTypeId", "2026-12-07")

        assertEquals(200, response.status)
        assertEquals(
            listOf("13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30"),
            JsonPath.read(response.contentAsString, "$.starts"),
        )
    }

    @Test
    fun `GET returns honestly empty starts for a day without availability`() {
        // Воскресенье 2026-12-13 — день без интервалов: честный пустой список
        val response = getSlots("$hourTypeId", "2026-12-13")

        assertEquals(200, response.status)
        assertEquals("2026-12-13", JsonPath.read(response.contentAsString, "$.date"))
        assertEquals(emptyList<String>(), JsonPath.read(response.contentAsString, "$.starts"))
    }

    @Test
    fun `GET returns empty starts before today and beyond the booking window`() {
        // Пятница 2026-12-04 — прошедший день; понедельник 2026-12-21 — за
        // Окном записи (сегодня и следующие 13 дней, ADR-0004)
        for (date in listOf("2026-12-04", "2026-12-21")) {
            val response = getSlots("$hourTypeId", date)
            assertEquals(200, response.status, "Ожидался 200 для даты: $date")
            assertEquals(
                emptyList<String>(),
                JsonPath.read(response.contentAsString, "$.starts"),
                "Ожидались пустые starts для даты: $date",
            )
        }
    }

    @Test
    fun `GET returns 404 envelope for an unknown meeting type`() {
        val unknownId = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000fff")
        val response = getSlots("$unknownId", "2026-12-07")

        assertEquals(404, response.status)
        assertErrorEnvelope(response)
    }

    @Test
    fun `GET returns 400 envelope with date field for malformed dates`() {
        for (date in listOf("not-a-date", "2026/12/07", "2026-2-6", "2026-02-30")) {
            val response = getSlots("$hourTypeId", date)
            assertEquals(400, response.status, "Ожидался 400 для даты: $date")
            assertErrorEnvelope(response)
            val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
            assertTrue("date" in fields, "Ожидалось поле date в errors[] для: $date")
        }
    }

    @Test
    fun `GET returns 400 envelope for a non-UUID type id and a missing date`() {
        assertEquals(400, getSlots("not-a-uuid", "2026-12-07").status)
        assertEquals(400, getSlots("$hourTypeId", null).status)
    }

    private fun getSlots(
        typeId: String,
        date: String?,
    ): MockHttpServletResponse =
        mockMvc
            .get("/public/v1/meeting-types/$typeId/slots") {
                if (date != null) {
                    param("date", date)
                }
            }.andReturn()
            .response

    private fun insertMeetingType(
        id: UUID,
        name: String,
        durationMinutes: Int,
    ) {
        jdbcClient
            .sql(
                """
                INSERT INTO meeting_type (id, name, description, duration_minutes)
                VALUES (:id, :name, :description, :duration_minutes)
                """.trimIndent(),
            ).param("id", id)
            .param("name", name)
            .param("description", "Описание: $name")
            .param("duration_minutes", durationMinutes)
            .update()
    }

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
