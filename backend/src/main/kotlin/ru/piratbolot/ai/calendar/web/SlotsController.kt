package ru.piratbolot.ai.calendar.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import ru.piratbolot.ai.calendar.api.ApiFieldError
import ru.piratbolot.ai.calendar.api.InvalidRequestException
import ru.piratbolot.ai.calendar.api.NotFoundException
import ru.piratbolot.ai.calendar.availability.AvailabilityRepository
import ru.piratbolot.ai.calendar.meeting.MeetingRepository
import ru.piratbolot.ai.calendar.meetingtype.MeetingTypeRepository
import ru.piratbolot.ai.calendar.slots.SlotCalculator
import ru.piratbolot.ai.calendar.slots.SlotsResponse
import ru.piratbolot.ai.calendar.support.Hhmm
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit
import java.util.UUID

/** Дата «YYYY-MM-DD». */
private val DATE_PATTERN = Regex("^\\d{4}-\\d{2}-\\d{2}$")

/**
 * Операция `/public/v1/meeting-types/{typeId}/slots` (ADR-0001, ADR-0004,
 * ADR-0005): свободные старты дня — Доступность (примыкающие интервалы слиты)
 * минус существующие Встречи минус прошедшие старты; Шаг стартов равен
 * длительности Типа встречи.
 */
@RestController
class SlotsController(
    private val meetingTypeRepository: MeetingTypeRepository,
    private val availabilityRepository: AvailabilityRepository,
    private val meetingRepository: MeetingRepository,
    private val clock: Clock,
) {
    @GetMapping("/public/v1/meeting-types/{typeId}/slots")
    fun list(
        @PathVariable typeId: UUID,
        @RequestParam date: String,
    ): SlotsResponse {
        val meetingType =
            meetingTypeRepository.findById(typeId)
                ?: throw NotFoundException("Тип встречи не найден")

        val localDate = parseDate(date)
        val availability = availabilityRepository.findAvailability()
        val zone = ZoneId.of(availability.timezone)

        val weekdayIndex = localDate.dayOfWeek.value // ISO: понедельник — 1
        val starts =
            SlotCalculator.compute(
                date = localDate,
                intervals = availability.daysInWireOrder()[weekdayIndex - 1],
                durationMinutes = meetingType.durationMinutes,
                busy = meetingRepository.findIntervalsByDate(localDate),
                zone = zone,
                nowMinute = clock.instant().truncatedTo(ChronoUnit.MINUTES),
                today = LocalDate.ofInstant(clock.instant(), zone),
            )
        return SlotsResponse(
            date = localDate.toString(),
            timezone = availability.timezone,
            starts = starts,
            startsAt = starts.map { startInstantOf(localDate, it, zone) },
        )
    }

    /** Момент старта «HH:MM» даты в Поясе календаря; все предложенные старты в нём существуют. */
    private fun startInstantOf(
        date: LocalDate,
        start: String,
        zone: ZoneId,
    ): Instant =
        checkNotNull(SlotCalculator.startInstant(date, Hhmm.toMinutes(start), zone)) {
            "Старт $start не существует в поясе $zone"
        }

    /** Дата запроса — «YYYY-MM-DD» и существующий календарный день (ADR-0005). */
    private fun parseDate(date: String): LocalDate {
        val fieldError = ApiFieldError("date", "invalid", "Дата должна быть в формате YYYY-MM-DD")
        if (!DATE_PATTERN.matches(date)) {
            throw InvalidRequestException("Дата указана неверно", listOf(fieldError))
        }
        return try {
            LocalDate.parse(date)
        } catch (_: DateTimeParseException) {
            throw InvalidRequestException("Дата указана неверно", listOf(fieldError))
        }
    }
}
