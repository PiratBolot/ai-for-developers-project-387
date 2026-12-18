package ru.piratbolot.ai.calendar.meeting

import ru.piratbolot.ai.calendar.api.SlotRevalidationException
import ru.piratbolot.ai.calendar.availability.AvailabilityInterval
import ru.piratbolot.ai.calendar.slots.SlotCalculator
import ru.piratbolot.ai.calendar.support.Hhmm
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Перевалидация Слота на POST (ADR-0004, ADR-0006): список Слотов —
 * advisory-превью, снапшот на момент выдачи, — единственная истина проверяется
 * здесь, по актуальному «сейчас», Окну записи и сетке Доступности.
 */
object MeetingSlotValidator {
    /**
     * Порядок фиксирован (ADR-0006): прошедший старт важнее Окна и сетки —
     * «время прошло» честнее «время занято».
     *
     * @param date дата Слота в Поясе календаря
     * @param startTime старт «HH:MM» — формат проверен валидацией данных (400)
     * @param durationMinutes длительность Типа встречи — Шаг стартов (ADR-0001)
     * @param intervals интервалы Доступности этого дня недели (ADR-0002)
     * @param zone Пояс календаря (ADR-0004)
     * @param nowMinute «Сейчас» — серверные часы, усечённые до минуты (ADR-0004)
     * @param today «Сегодня» Окна записи — календарный день Пояса календаря
     */
    fun validate(
        date: LocalDate,
        startTime: String,
        durationMinutes: Int,
        intervals: List<AvailabilityInterval>,
        zone: ZoneId,
        nowMinute: Instant,
        today: LocalDate,
    ) {
        val startMinute = Hhmm.toMinutes(startTime)
        val instant = SlotCalculator.startInstant(date, startMinute, zone)
        if (instant != null && instant.isBefore(nowMinute)) {
            throw SlotRevalidationException("slot_in_past", "Выбранное время уже прошло")
        }
        if (date < today || date > today.plusDays(SlotCalculator.WINDOW_DAYS - 1L)) {
            throw SlotRevalidationException("slot_outside_window", "Дата вне Окна записи")
        }
        if (startTime !in SlotCalculator.gridStarts(date, intervals, durationMinutes, zone)) {
            throw SlotRevalidationException("slot_off_grid", "Время не на сетке Доступности")
        }
    }
}
