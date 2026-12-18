package ru.piratbolot.ai.calendar.meeting

import org.springframework.stereotype.Component
import ru.piratbolot.ai.calendar.api.NotFoundException
import ru.piratbolot.ai.calendar.availability.AvailabilityRepository
import ru.piratbolot.ai.calendar.meetingtype.MeetingTypeRepository
import ru.piratbolot.ai.calendar.support.Hhmm
import ru.piratbolot.ai.calendar.support.UuidV7
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * Подтверждение Записи (GLOSSARY, ADR-0005, ADR-0006): фиксированный конвейер
 * проверок 400 → 404 → 422 → 409. Список Слотов — advisory-превью, единственная
 * истина — этот конвейер и вставка Встречи.
 */
@Component
class MeetingService(
    private val meetingTypeRepository: MeetingTypeRepository,
    private val availabilityRepository: AvailabilityRepository,
    private val meetingRepository: MeetingRepository,
    private val clock: Clock,
) {
    fun create(request: CreateMeetingRequest): Meeting {
        // 400 — ошибки данных (ADR-0003, ADR-0005)
        val slot = MeetingValidator.validated(request)

        // 404 — неизвестный Тип встречи (ADR-0005)
        val meetingType =
            meetingTypeRepository.findById(slot.meetingTypeId)
                ?: throw NotFoundException("Тип встречи не найден")

        // 422 — перевалидация времени по актуальному «сейчас» (ADR-0004, ADR-0006)
        val availability = availabilityRepository.findAvailability()
        val zone = ZoneId.of(availability.timezone)
        val weekdayIndex = slot.date.dayOfWeek.value // ISO: понедельник — 1
        MeetingSlotValidator.validate(
            date = slot.date,
            startTime = slot.startTime,
            durationMinutes = meetingType.durationMinutes,
            intervals = availability.daysInWireOrder()[weekdayIndex - 1],
            zone = zone,
            nowMinute = clock.instant().truncatedTo(ChronoUnit.MINUTES),
            today = LocalDate.ofInstant(clock.instant(), zone),
        )

        // 409 — Конфликт занятости: exclusion-констрейнт БД на вставке (ADR-0006)
        val id = UuidV7.generate()
        val endMinute = Hhmm.toMinutes(slot.startTime) + meetingType.durationMinutes
        val endTime = Hhmm.ofMinutes(endMinute)
        meetingRepository.insert(
            id = id,
            meetingTypeId = meetingType.id,
            date = slot.date,
            startTime = slot.startTime,
            endTime = endTime,
            zone = zone,
            guest = slot.guest,
        )

        return Meeting(
            id = id,
            meetingType = MeetingTypeSummary(id = meetingType.id, name = meetingType.name),
            date = slot.date.toString(),
            startTime = slot.startTime,
            endTime = endTime,
            guest = slot.guest,
        )
    }

    /**
     * Предстоящие встречи (GLOSSARY, ADR-0005, ADR-0007): будущие Встречи
     * всех Типов по времени старта; «сейчас» — серверные часы, усечённые
     * до минуты (ADR-0004).
     */
    fun listUpcoming(): List<Meeting> = meetingRepository.findUpcoming(clock.instant().truncatedTo(ChronoUnit.MINUTES))
}
