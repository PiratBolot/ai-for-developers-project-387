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
 * Интеграционные тесты Предстоящих встреч `GET /public/v1/meetings`
 * (ADR-0005, ADR-0007): только будущие Встречи, порядок по времени старта,
 * время «как записано» с Комментарием гостя в выдаче. Часы управляются
 * тестом: «сейчас» — 2026-12-07T10:30:45Z, понедельник 13:30 по Europe/Moscow
 * (seed 003-availability.yaml: Пн–Пт 09:00–17:00).
 */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration::class)
class MeetingsListApiTest {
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
    fun `GET returns 200 with an empty array when there are no meetings`() {
        val response = getMeetings()
        assertEquals(200, response.status)
        assertTrue((response.contentType ?: "").startsWith("application/json"))
        val body: List<*> = JsonPath.read(response.contentAsString, "$")
        assertTrue(body.isEmpty())
    }

    @Test
    fun `GET returns only future meetings ordered by start time`() {
        // Создаются не в хронологическом порядке: список сортирует сервер
        postMeeting("2026-12-07", "16:00")
        postMeeting("2026-12-07", "14:00")
        postMeeting("2026-12-08", "09:00")
        postMeeting("2026-12-07", "15:00", halfHourTypeId)

        // «Сейчас» — 14:31 Europe/Moscow: Встреча 14:00 уже началась — в списке её нет
        testClock.set(Instant.parse("2026-12-07T11:31:00Z"))

        val response = getMeetings()
        assertEquals(200, response.status)
        val dates: List<String> = JsonPath.read(response.contentAsString, "$[*].date")
        val times: List<String> = JsonPath.read(response.contentAsString, "$[*].startTime")
        assertEquals(
            listOf("2026-12-07", "2026-12-07", "2026-12-08"),
            dates,
        )
        assertEquals(listOf("15:00", "16:00", "09:00"), times)
    }

    @Test
    fun `a meeting starting exactly now is still listed until the minute is gone`() {
        // ADR-0004: старт «ровно сейчас» предлагается до конца минуты —
        // та же граница, на которой Встреча остаётся в Предстоящих (ADR-0007)
        postMeeting("2026-12-07", "13:30", halfHourTypeId)
        val now = getMeetings()
        val nowTimes: List<String> = JsonPath.read(now.contentAsString, "$[*].startTime")
        assertTrue("13:30" in nowTimes)

        testClock.set(Instant.parse("2026-12-07T10:31:00Z"))
        val later = getMeetings()
        val laterTimes: List<String> = JsonPath.read(later.contentAsString, "$[*].startTime")
        assertTrue("13:30" !in laterTimes)
    }

    @Test
    fun `GET includes the guest comment in the payload`() {
        postMeeting("2026-12-07", "14:00", comment = "Подготовлю вопросы заранее")
        postMeeting("2026-12-07", "15:00", halfHourTypeId)

        val body = getMeetings().contentAsString
        val firstComment: String = JsonPath.read(body, "$[0].guest.comment")
        assertEquals("Подготовлю вопросы заранее", firstComment)
        // Комментарий не введён — поля comment в госте нет (ADR-0003)
        val second: Map<*, *> = JsonPath.read(body, "$[1].guest")
        assertFalse("comment" in second.keys)
    }

    /** Встреча — через тот же HTTP-шов POST: единственный способ создать Встречу. */
    private fun postMeeting(
        date: String,
        startTime: String,
        typeId: UUID = hourTypeId,
        comment: String? = null,
    ) {
        val guest =
            if (comment == null) {
                """{"name": "Аня", "email": "anya@example.com"}"""
            } else {
                """{"name": "Аня", "email": "anya@example.com", "comment": "$comment"}"""
            }
        val content =
            """{"meetingTypeId": "$typeId", "date": "$date", "startTime": "$startTime", "guest": $guest}"""
        val response =
            mockMvc
                .post("/public/v1/meetings") {
                    contentType = MediaType.APPLICATION_JSON
                    this.content = content
                }.andReturn()
                .response
        assertEquals(
            201,
            response.status,
            "Подготовка Встречи $date $startTime не удалась: ${response.contentAsString}",
        )
    }

    private fun getMeetings(): MockHttpServletResponse =
        mockMvc
            .get("/public/v1/meetings")
            .andReturn()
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
}
