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
import org.springframework.test.web.servlet.post
import java.util.UUID

/**
 * Интеграционные тесты операций `/public/v1/meeting-types` (ADR-0005):
 * проверяются коды ответов, Content-Type и тела по единому конверту ошибок.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration::class)
class MeetingTypeApiTest {
    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var jdbcClient: JdbcClient

    @BeforeEach
    fun clearTable() {
        jdbcClient.sql("DELETE FROM meeting_type").update()
    }

    @Test
    fun `GET returns empty list when no meeting types exist`() {
        mockMvc
            .get("/public/v1/meeting-types")
            .andExpect {
                status { isOk() }
                content { contentTypeCompatibleWith("application/json") }
                content { json("[]") }
            }
    }

    @Test
    fun `POST creates meeting type with server-generated UUIDv7 id`() {
        val content =
            """
            {"name": "  Консультация  ", "description": "Обсуждаем задачу", "durationMinutes": 30}
            """.trimIndent()
        val response =
            mockMvc
                .post("/public/v1/meeting-types") {
                    contentType = MediaType.APPLICATION_JSON
                    this.content = content
                }.andExpect {
                    status { isCreated() }
                    content { contentTypeCompatibleWith("application/json") }
                    jsonPath("$.name") { value("Консультация") }
                    jsonPath("$.description") { value("Обсуждаем задачу") }
                    jsonPath("$.durationMinutes") { value(30) }
                }.andReturn()
                .response.contentAsString

        val id = UUID.fromString(JsonPath.read(response, "$.id"))
        assertEquals(7, id.version())

        mockMvc
            .get("/public/v1/meeting-types")
            .andExpect {
                status { isOk() }
                content {
                    json(
                        """[{"id": "$id", "name": "Консультация", "description": "Обсуждаем задачу", "durationMinutes": 30}]""",
                        strict = false,
                    )
                }
            }
    }

    @Test
    fun `GET sorts meeting types by name ascending`() {
        createMeetingType(name = "Разбор кода", durationMinutes = 60)
        createMeetingType(name = "Аудит", durationMinutes = 30)
        createMeetingType(name = "Воркшоп", durationMinutes = 90)

        val response =
            mockMvc
                .get("/public/v1/meeting-types")
                .andExpect {
                    status { isOk() }
                    content { contentTypeCompatibleWith("application/json") }
                }.andReturn()
                .response.contentAsString

        assertEquals(listOf("Аудит", "Воркшоп", "Разбор кода"), JsonPath.read<List<String>>(response, "$[*].name"))
    }

    @Test
    fun `GET breaks name ties by id ascending`() {
        val firstId = createMeetingType(name = "Ретро", durationMinutes = 30)
        Thread.sleep(5) // разные 48-битные метки времени в UUIDv7
        val secondId = createMeetingType(name = "Ретро", durationMinutes = 60)

        val response =
            mockMvc
                .get("/public/v1/meeting-types")
                .andExpect {
                    status { isOk() }
                    content { contentTypeCompatibleWith("application/json") }
                }.andReturn()
                .response.contentAsString

        assertEquals(listOf(firstId, secondId), JsonPath.read<List<String>>(response, "$[*].id"))
    }

    @Test
    fun `POST returns 400 with per-field details for invalid data`() {
        val cases: Map<String, String> =
            mapOf(
                """{"name": "   ", "description": "Описание", "durationMinutes": 30}""" to "name",
                """{"name": "", "description": "Описание", "durationMinutes": 30}""" to "name",
                """{"name": "${"x".repeat(101)}", "description": "Описание", "durationMinutes": 30}""" to "name",
                """{"name": "Название", "description": "", "durationMinutes": 30}""" to "description",
                """{"name": "Название", "description": "   ", "durationMinutes": 30}""" to "description",
                """{"name": "Название", "description": "${"x".repeat(501)}", "durationMinutes": 30}""" to "description",
                """{"name": "Название", "description": "Описание", "durationMinutes": 4}""" to "durationMinutes",
                """{"name": "Название", "description": "Описание", "durationMinutes": 1441}""" to "durationMinutes",
                """{"name": "Название", "description": "Описание"}""" to "durationMinutes",
            )
        for ((content, field) in cases) {
            val response = postJson(content)
            assertEquals(400, response.status, "Ожидался 400 для: $content")
            assertErrorEnvelope(response)
            val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
            assertTrue(field in fields, "Ожидалось '$field' в errors[] для: $content")
        }
    }

    @Test
    fun `POST collects all invalid fields into errors`() {
        val response = postJson("""{"name": "   ", "description": "", "durationMinutes": 0}""")
        assertEquals(400, response.status)
        val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
        assertEquals(setOf("name", "description", "durationMinutes"), fields.toSet())
    }

    @Test
    fun `POST returns 400 envelope for malformed JSON`() {
        val response = postJson("{ not json")
        assertEquals(400, response.status)
        assertErrorEnvelope(response)
    }

    private fun postJson(content: String): MockHttpServletResponse =
        mockMvc
            .post("/public/v1/meeting-types") {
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

    private fun createMeetingType(
        name: String,
        durationMinutes: Int,
    ): String {
        val description = "Описание: $name"
        val response =
            mockMvc
                .post("/public/v1/meeting-types") {
                    contentType = MediaType.APPLICATION_JSON
                    content =
                        """
                        {"name": "$name", "description": "$description", "durationMinutes": $durationMinutes}
                        """.trimIndent()
                }.andExpect { status { isCreated() } }
                .andReturn()
                .response.contentAsString
        return UUID.fromString(JsonPath.read(response, "$.id")).toString()
    }
}
