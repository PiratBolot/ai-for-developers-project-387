package ru.piratbolot.ai.calendar

import com.jayway.jsonpath.JsonPath
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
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
import org.springframework.test.context.bean.override.convention.TestBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import ru.piratbolot.ai.calendar.support.TestClock
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID

/**
 * Интеграционные тесты подтверждения Записи `POST /public/v1/meetings`
 * (ADR-0003, ADR-0004, ADR-0005, ADR-0006): фиксированный конвейер
 * 400 → 404 → 422 → 409, канонический пример урока, тела по единому конверту
 * ошибок. Часы управляются тестом: «сейчас» — 2026-12-07T10:30:45Z,
 * понедельник 13:30 по Europe/Moscow (seed 003-availability.yaml: Пн–Пт
 * 09:00–17:00).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration::class)
class MeetingsApiTest {
    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var jdbcClient: JdbcClient

    /** Управляемые часы: тест двигает «сейчас» между шагами сценария (ADR-0004). */
    @TestBean
    private lateinit var clock: Clock

    companion object {
        @JvmStatic
        private val testClock = TestClock(Instant.parse("2026-12-07T10:30:45Z"), ZoneOffset.UTC)

        @JvmStatic
        fun clock(): Clock = testClock
    }

    private val hourTypeId: UUID = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000060")
    private val halfHourTypeId: UUID = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000030")

    @BeforeEach
    fun resetData() {
        jdbcClient.sql("DELETE FROM meeting").update()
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
        testClock.set(Instant.parse("2026-12-07T10:30:45Z"))
    }

    @Test
    fun `POST returns 400 with field errors for invalid data`() {
        val cases: Map<String, String> =
            mapOf(
                // Данные гостя (ADR-0003)
                validBody(guest = guestBody(name = "   ")) to "guest.name",
                validBody(guest = guestBody(name = null)) to "guest.name",
                validBody(guest = guestBody(name = "x".repeat(101))) to "guest.name",
                validBody(guest = guestBody(email = null)) to "guest.email",
                validBody(guest = guestBody(email = "  ")) to "guest.email",
                validBody(guest = guestBody(email = "no-at-symbol")) to "guest.email",
                validBody(guest = guestBody(email = "a@b@c.d")) to "guest.email",
                validBody(guest = guestBody(email = "a@bd")) to "guest.email",
                validBody(guest = guestBody(email = "a b@c.d")) to "guest.email",
                validBody(guest = guestBody(email = "x".repeat(251) + "@a.b")) to "guest.email",
                validBody(guest = guestBody(comment = "")) to "guest.comment",
                validBody(guest = guestBody(comment = "   ")) to "guest.comment",
                validBody(guest = guestBody(comment = "x".repeat(501))) to "guest.comment",
                // Слот
                validBody(meetingTypeId = null) to "meetingTypeId",
                validBody(meetingTypeId = "not-a-uuid") to "meetingTypeId",
                validBody(date = null) to "date",
                validBody(date = "not-a-date") to "date",
                validBody(date = "2026-02-30") to "date",
                validBody(startTime = null) to "startTime",
                validBody(startTime = "24:00") to "startTime",
                validBody(startTime = "9:00") to "startTime",
                // Данные гостя целиком отсутствуют
                """{"meetingTypeId": "$hourTypeId", "date": "2026-12-07", "startTime": "14:00"}""" to "guest",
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
    fun `POST rejects an explicit null comment as a data error`() {
        // ADR-0003: явные "" и null Комментария отвергаются целиком —
        // молчаливо сохранять или выбрасывать ввод нельзя
        val response =
            postJson(
                validBody(guest = """{"comment": null, "name": "Аня", "email": "anya@example.com"}"""),
            )
        assertEquals(400, response.status)
        assertErrorEnvelope(response)
        val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
        assertTrue("guest.comment" in fields)
    }

    @Test
    fun `POST collects all invalid fields into errors`() {
        val content =
            """
            {"meetingTypeId": "not-a-uuid", "date": "not-a-date", "startTime": "24:00",
             "guest": {"name": " ", "email": "nope", "comment": "   "}}
            """.trimIndent()
        val response = postJson(content)
        assertEquals(400, response.status)
        val fields: List<String> = JsonPath.read(response.contentAsString, "$.errors[*].field")
        assertEquals(
            setOf("meetingTypeId", "date", "startTime", "guest.name", "guest.email", "guest.comment"),
            fields.toSet(),
        )
    }

    @Test
    fun `POST returns 400 envelope for malformed JSON`() {
        val response = postJson("{ not json")
        assertEquals(400, response.status)
        assertErrorEnvelope(response)
    }

    @Test
    fun `POST returns 404 envelope for an unknown meeting type`() {
        val unknownId = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000fff")
        val response = postJson(validBody(meetingTypeId = unknownId.toString()))
        assertEquals(404, response.status)
        assertErrorEnvelope(response)
        assertEquals("meeting_type_not_found", JsonPath.read(response.contentAsString, "$.code"))
    }

    @Test
    fun `pipeline order is fixed - 400 before 404 before 422`() {
        val unknownId = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000fff")
        // 400 раньше 404: кривые данные отвергаются до поиска типа (ADR-0006)
        val dataError = postJson(validBody(meetingTypeId = unknownId.toString(), guest = guestBody(name = " ")))
        assertEquals(400, dataError.status)
        assertEquals("validation_failed", JsonPath.read(dataError.contentAsString, "$.code"))
        // 404 раньше 422: неизвестный тип — до перевалидации времени
        val notFound = postJson(validBody(meetingTypeId = unknownId.toString(), startTime = "13:00"))
        assertEquals(404, notFound.status)
        assertEquals("meeting_type_not_found", JsonPath.read(notFound.contentAsString, "$.code"))
    }

    @Test
    fun `POST returns 422 slot_in_past for a start already gone`() {
        // «Сейчас» — 13:30 Europe/Moscow: старт 13:00 уже прошёл (ADR-0004)
        val response = postJson(validBody(startTime = "13:00"))
        assertEquals(422, response.status)
        assertErrorEnvelope(response)
        assertEquals("slot_in_past", JsonPath.read(response.contentAsString, "$.code"))
    }

    @Test
    fun `POST returns 422 slot_in_past for a start in a past day`() {
        // Прошедший день — тоже slot_in_past: проверка времени детерминирована
        // относительно часов, Окно записи шире (ADR-0006)
        val response = postJson(validBody(date = "2026-12-04", startTime = "16:00"))
        assertEquals(422, response.status)
        assertEquals("slot_in_past", JsonPath.read(response.contentAsString, "$.code"))
    }

    @Test
    fun `POST returns 422 slot_outside_window beyond the booking window`() {
        // Сегодня + 13 дней — 2026-12-20; понедельник 2026-12-21 уже за Окном
        val response = postJson(validBody(date = "2026-12-21", startTime = "09:00"))
        assertEquals(422, response.status)
        assertErrorEnvelope(response)
        assertEquals("slot_outside_window", JsonPath.read(response.contentAsString, "$.code"))
    }

    @Test
    fun `POST returns 422 slot_off_grid when the start is off the step grid`() {
        // Часовой шаг стартов: 14:30 не на сетке (ADR-0001)
        val response = postJson(validBody(startTime = "14:30"))
        assertEquals(422, response.status)
        assertErrorEnvelope(response)
        assertEquals("slot_off_grid", JsonPath.read(response.contentAsString, "$.code"))
        // Получасовой шаг: 14:15 тоже не на сетке
        val halfHourResponse = postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "14:15"))
        assertEquals(422, halfHourResponse.status)
        assertEquals("slot_off_grid", JsonPath.read(halfHourResponse.contentAsString, "$.code"))
    }

    @Test
    fun `POST creates a meeting and returns it whole`() {
        val response =
            postJson(
                validBody(
                    guest = """{"name": "  Аня  ", "email": "  anya@example.com  ", "comment": "  Первая запись  "}""",
                ),
            )
        assertEquals(201, response.status)
        assertTrue((response.contentType ?: "").startsWith("application/json"))
        val body = response.contentAsString
        val id: String = JsonPath.read(body, "$.id")
        assertEquals(7, UUID.fromString(id).version())
        assertEquals(hourTypeId.toString(), JsonPath.read(body, "$.meetingType.id"))
        assertEquals("Разбор кода", JsonPath.read(body, "$.meetingType.name"))
        assertEquals("2026-12-07", JsonPath.read(body, "$.date"))
        assertEquals("14:00", JsonPath.read(body, "$.startTime"))
        assertEquals("15:00", JsonPath.read(body, "$.endTime"))
        assertEquals("Аня", JsonPath.read(body, "$.guest.name"))
        assertEquals("anya@example.com", JsonPath.read(body, "$.guest.email"))
        assertEquals("Первая запись", JsonPath.read(body, "$.guest.comment"))
    }

    @Test
    fun `POST omits comment when the guest left it out`() {
        // Комментарий не введён — поля comment в ответе нет (ADR-0003)
        val response = postJson(validBody())
        assertEquals(201, response.status)
        val guest: Map<*, *> = JsonPath.read(response.contentAsString, "$.guest")
        assertFalse("comment" in guest.keys)
    }

    @Test
    fun `POST offers the start exactly now`() {
        // ADR-0004: старт «ровно сейчас» (13:30) предлагается до конца минуты
        val response = postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "13:30"))
        assertEquals(201, response.status)
        assertEquals("13:30", JsonPath.read(response.contentAsString, "$.startTime"))
        assertEquals("14:00", JsonPath.read(response.contentAsString, "$.endTime"))
    }

    @Test
    fun `canonical lesson example - overlap is 409, adjacency is 201`() {
        // Часы на 10:00 Europe/Moscow: создаём Встречу 10:00–11:00
        testClock.set(Instant.parse("2026-12-07T07:00:00Z"))
        assertEquals(201, postJson(validBody(startTime = "10:00")).status)

        // 10:30–11:00 пересекается — 409 slot_conflict: конверт без errors[]
        // и без данных о чужой Встрече (ADR-0006)
        val conflict = postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "10:30"))
        assertEquals(409, conflict.status)
        assertErrorEnvelope(conflict)
        val conflictBody: Map<*, *> = JsonPath.read(conflict.contentAsString, "$")
        assertEquals(setOf("code", "message"), conflictBody.keys.toSet())
        assertEquals("slot_conflict", JsonPath.read(conflict.contentAsString, "$.code"))

        // 11:00 примыкает — 201 (полуоткрытые интервалы, GLOSSARY)
        assertEquals(201, postJson(validBody(startTime = "11:00")).status)
    }

    @Test
    fun `a slot both past and conflicting is 422 slot_in_past`() {
        // Встречи 13:30–14:00 и 14:00–14:30 подтверждены; время ушло вперёд:
        // старт 14:00 и прошёл, и пересекается — past важнее конфликта (ADR-0006)
        assertEquals(201, postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "13:30")).status)
        assertEquals(201, postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "14:00")).status)

        testClock.set(Instant.parse("2026-12-07T11:15:00Z"))
        val response = postJson(validBody(meetingTypeId = halfHourTypeId.toString(), startTime = "14:00"))
        assertEquals(422, response.status)
        assertEquals("slot_in_past", JsonPath.read(response.contentAsString, "$.code"))
    }

    @Test
    fun `created meetings are subtracted from the day's slots`() {
        // Встреча 14:00–15:00 заняла слоты обоих типов, пересекающиеся с ней
        assertEquals(201, postJson(validBody(startTime = "14:00")).status)

        assertEquals(listOf("15:00", "16:00"), getSlots(hourTypeId))
        assertEquals(
            listOf("13:30", "15:00", "15:30", "16:00", "16:30"),
            getSlots(halfHourTypeId),
        )
    }

    /** Тело запроса с Данными гостя по умолчанию (ADR-0003). */
    private fun validBody(
        meetingTypeId: String? = hourTypeId.toString(),
        date: String? = "2026-12-07",
        startTime: String? = "14:00",
        guest: String? = guestBody(),
    ): String {
        val parts =
            listOfNotNull(
                meetingTypeId?.let { """"meetingTypeId": "$it"""" },
                date?.let { """"date": "$it"""" },
                startTime?.let { """"startTime": "$it"""" },
                guest?.let { """"guest": $it""" },
            )
        return "{${parts.joinToString(", ")}}"
    }

    /** Данные гостя; null — поле отсутствует, "" — явная пустая строка. */
    private fun guestBody(
        name: String? = "Аня",
        email: String? = "anya@example.com",
        comment: String? = null,
    ): String {
        val parts =
            listOfNotNull(
                name?.let { """"name": "$it"""" },
                email?.let { """"email": "$it"""" },
                comment?.let { """"comment": "$it"""" },
            )
        return "{${parts.joinToString(", ")}}"
    }

    private fun postJson(content: String): MockHttpServletResponse =
        mockMvc
            .post("/public/v1/meetings") {
                contentType = MediaType.APPLICATION_JSON
                this.content = content
            }.andReturn()
            .response

    /** Слоты дня — через тот же HTTP-шов: занятость вычитается из выдачи. */
    private fun getSlots(
        typeId: UUID,
        date: String = "2026-12-07",
    ): List<String> =
        mockMvc
            .get("/public/v1/meeting-types/$typeId/slots") { param("date", date) }
            .andReturn()
            .response
            .contentAsString
            .let { JsonPath.read(it, "$.starts") }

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
