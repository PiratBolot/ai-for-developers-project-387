package ru.piratbolot.ai.calendar.meeting

import org.springframework.dao.DataAccessException
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import ru.piratbolot.ai.calendar.api.SlotConflictException
import ru.piratbolot.ai.calendar.support.Hhmm
import java.sql.SQLException
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.UUID

/** Нарушение exclusion-констрейнта: пересечение диапазонов (Postgres). */
private const val EXCLUSION_SQLSTATE = "23P01"

/** Проигравший взаимное ожидание двух вставок — прерван детектором дедлоков. */
private const val DEADLOCK_SQLSTATE = "40P01"

/**
 * Хранилище Встреч (GLOSSARY, ADR-0006): наивные date/start_time/end_time —
 * ровно то, что выбрал Гость и что уходит на провод («24:00» — допустимый
 * конец), мгновения starts_at/ends_at — вычисленные сервером через Пояс
 * календаря; обе пары пишутся одним INSERT. «Не более одной Встречи в момент»
 * проверяет exclusion-констрейнт БД.
 */
@Component
class MeetingRepository(
    private val jdbcClient: JdbcClient,
) {
    /** Интервалы существующих Встреч даты — занятость при вычислении Слотов. */
    fun findIntervalsByDate(date: LocalDate): List<BusyInterval> =
        jdbcClient
            .sql("SELECT start_time, end_time FROM meeting WHERE date = :date")
            .param("date", date)
            .query { rs, _ ->
                BusyInterval(
                    startMinute = Hhmm.toMinutes(rs.getString("start_time")),
                    endMinute = Hhmm.toMinutes(rs.getString("end_time")),
                )
            }.list()

    /**
     * Предстоящие встречи (GLOSSARY, ADR-0007): будущие Встречи всех Типов
     * одним списком по времени старта. Будущая — «сейчас» не наступил её
     * `starts_at`: сравнение мгновений с усечёнными до минуты часами — ровно
     * та граница, на которой Слоты предлагаются (старт «ровно сейчас»,
     * ADR-0004). Порядок — `starts_at` asc, ничья — по id; наивные значения
     * уходят на провод «как записано», имя типа — живым джойном (типы
     * неизменяемы, ADR-0007).
     */
    fun findUpcoming(nowMinute: Instant): List<Meeting> =
        jdbcClient
            .sql(
                """
                SELECT m.id, m.date, m.start_time, m.end_time,
                       m.guest_name, m.guest_email, m.guest_comment,
                       mt.id AS type_id, mt.name AS type_name
                FROM meeting m
                JOIN meeting_type mt ON mt.id = m.meeting_type_id
                WHERE m.starts_at >= :now_minute
                ORDER BY m.starts_at, m.id
                """.trimIndent(),
            ).param("now_minute", toOffsetDateTime(nowMinute))
            .query { rs, _ ->
                Meeting(
                    id = rs.getObject("id", UUID::class.java),
                    meetingType =
                        MeetingTypeSummary(
                            id = rs.getObject("type_id", UUID::class.java),
                            name = rs.getString("type_name"),
                        ),
                    date = rs.getDate("date").toLocalDate().toString(),
                    startTime = rs.getString("start_time"),
                    endTime = rs.getString("end_time"),
                    guest =
                        Guest(
                            name = rs.getString("guest_name"),
                            email = rs.getString("guest_email"),
                            comment = rs.getString("guest_comment"),
                        ),
                )
            }.list()

    /**
     * Вставка Встречи: мгновения вычисляются в момент записи через Пояс
     * календаря (ADR-0006). Нарушение exclusion-констрейнта — Конфликт
     * занятости 409: гонка двух одновременных POST даёт ровно один 201.
     */
    fun insert(
        id: UUID,
        meetingTypeId: UUID,
        date: LocalDate,
        startTime: String,
        endTime: String,
        zone: ZoneId,
        guest: Guest,
    ) {
        try {
            jdbcClient
                .sql(
                    """
                    INSERT INTO meeting
                      (id, meeting_type_id, date, start_time, end_time,
                       starts_at, ends_at, guest_name, guest_email, guest_comment)
                    VALUES
                      (:id, :meeting_type_id, :date, :start_time, :end_time,
                       :starts_at, :ends_at, :guest_name, :guest_email, :guest_comment)
                    """.trimIndent(),
                ).param("id", id)
                .param("meeting_type_id", meetingTypeId)
                .param("date", date)
                .param("start_time", startTime)
                .param("end_time", endTime)
                .param("starts_at", toOffsetDateTime(instantOf(date, Hhmm.toMinutes(startTime), zone)))
                .param("ends_at", toOffsetDateTime(instantOf(date, Hhmm.toMinutes(endTime), zone)))
                .param("guest_name", guest.name)
                .param("guest_email", guest.email)
                .param("guest_comment", guest.comment)
                .update()
        } catch (exception: DataAccessException) {
            if (isInsertRaceLoss(exception)) {
                throw SlotConflictException()
            }
            throw exception
        }
    }

    /**
     * Проигравший гонку вставок (ADR-0006): либо его диапазон уже занят
     * зафиксированной Встречей (нарушение exclusion-констрейнта, 23P01), либо
     * обе вставки пересекаются и взаимно ждали — Postgres прерывает одну из них
     * как дедлок (40P01), Встреча-победительница уже заняла Слот.
     */
    private fun isInsertRaceLoss(exception: DataAccessException): Boolean {
        var cause: Throwable? = exception
        while (cause != null) {
            if (cause is SQLException && cause.sqlState in setOf(EXCLUSION_SQLSTATE, DEADLOCK_SQLSTATE)) {
                return true
            }
            cause = cause.cause
        }
        return false
    }

    /**
     * Мгновение наивного времени в Поясе календаря (ADR-0004): неоднозначное
     * время «повторённого» часа — раннее вхождение; несуществующее (разрыв
     * DST) — офсет до разрыва, определённое java.time поведение.
     */
    private fun instantOf(
        date: LocalDate,
        minuteOfDay: Int,
        zone: ZoneId,
    ): Instant {
        val local = date.atStartOfDay().plusMinutes(minuteOfDay.toLong())
        val offsets = zone.rules.getValidOffsets(local)
        val offset = if (offsets.isEmpty()) zone.rules.getOffset(local) else offsets.first()
        return local.toInstant(offset)
    }

    /** timestamptz уходит в Postgres как OffsetDateTime. */
    private fun toOffsetDateTime(instant: Instant): OffsetDateTime = OffsetDateTime.ofInstant(instant, ZoneOffset.UTC)
}
