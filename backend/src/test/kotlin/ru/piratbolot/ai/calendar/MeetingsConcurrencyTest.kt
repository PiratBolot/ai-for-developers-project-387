package ru.piratbolot.ai.calendar

import com.jayway.jsonpath.JsonPath
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.context.annotation.Import
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.test.context.bean.override.convention.TestBean
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Гонка двух одновременных POST на пересекающиеся Слоты (ADR-0006): правило
 * «не более одной Встречи в момент» проверяет exclusion-констрейнт БД — ровно
 * один 201 и один 409. Реальный HTTP-сервер: MockMvc не создаёт гонку.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration::class)
class MeetingsConcurrencyTest {
    /** Порт реального сервера; context-path /api/calendar (application.yml). */
    @LocalServerPort
    private val port: Int = 0

    @Autowired
    private lateinit var jdbcClient: JdbcClient

    /** Фиксированные часы: 13:30 Europe/Moscow, слоты 14:00+ в будущем (ADR-0004). */
    @TestBean
    private lateinit var clock: Clock

    companion object {
        @JvmStatic
        fun clock(): Clock = Clock.fixed(Instant.parse("2026-12-07T10:30:45Z"), ZoneOffset.UTC)
    }

    private val hourTypeId: UUID = UUID.fromString("0198f6a1-7a2b-7000-8000-000000000060")

    private val httpClient: HttpClient = HttpClient.newHttpClient()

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
        jdbcClient
            .sql(
                """
                INSERT INTO meeting_type (id, name, description, duration_minutes)
                VALUES (:id, 'Разбор кода', 'Описание', 60)
                """.trimIndent(),
            ).param("id", hourTypeId)
            .update()
    }

    @Test
    fun `two concurrent posts on the same slot yield exactly one 201 and one 409`() {
        // Несколько раундов на независимых слотах — гонка воспроизводится надёжно
        for (startTime in listOf("14:00", "15:00", "16:00")) {
            val barrier = CyclicBarrier(2)
            val executor = Executors.newFixedThreadPool(2)
            try {
                val futures =
                    (1..2).map { guestNumber ->
                        executor.submit(
                            Callable {
                                barrier.await()
                                post(guestNumber, startTime)
                            },
                        )
                    }
                val responses = futures.map { it.get(30, TimeUnit.SECONDS) }
                val statuses = responses.map { it.first }
                assertEquals(
                    setOf(201, 409),
                    statuses.toSet(),
                    "Раунд $startTime: ожидались ровно один 201 и один 409, получены $statuses",
                )
                val conflictBody = responses.first { it.first == 409 }.second
                assertEquals("slot_conflict", JsonPath.read(conflictBody, "$.code"))
                val createdBody = responses.first { it.first == 201 }.second
                assertEquals(startTime, JsonPath.read(createdBody, "$.startTime"))
            } finally {
                executor.shutdownNow()
            }
        }
    }

    /** POST Встречи от имени гостя [guestNumber] на старт [startTime]. */
    private fun post(
        guestNumber: Int,
        startTime: String,
    ): Pair<Int, String> {
        val body =
            """{"meetingTypeId": "$hourTypeId", "date": "2026-12-07", "startTime": "$startTime", """ +
                """"guest": {"name": "Гость $guestNumber", "email": "guest$guestNumber@example.com"}}"""
        val request =
            HttpRequest
                .newBuilder(URI.create("http://localhost:$port/api/calendar/public/v1/meetings"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build()
        val response = httpClient.send(request, HttpResponse.BodyHandlers.ofString())
        val contentType = response.headers().firstValue("Content-Type").orElse("")
        assertTrue(contentType.startsWith("application/json"), "Ожидался application/json")
        return response.statusCode() to response.body()
    }
}
