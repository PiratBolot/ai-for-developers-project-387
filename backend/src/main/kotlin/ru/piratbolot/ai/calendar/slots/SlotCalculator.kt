package ru.piratbolot.ai.calendar.slots

import ru.piratbolot.ai.calendar.availability.AvailabilityInterval
import ru.piratbolot.ai.calendar.meeting.BusyInterval
import ru.piratbolot.ai.calendar.support.Hhmm
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Вычисление Слотов (GLOSSARY, ADR-0001, ADR-0002, ADR-0004) — чистая функция
 * времени: старты замощают интервалы Доступности с Шагом стартов, равным
 * длительности Типа встречи, слот целиком помещается в интервал и не
 * пересекается с существующими Встречами.
 */
object SlotCalculator {
    /** Длина Окна записи (GLOSSARY): сегодня и следующие 13 дней. */
    const val WINDOW_DAYS = 14

    /**
     * Свободные старты «HH:MM» по возрастанию для даты [date].
     *
     * @param intervals интервалы Доступности этого дня недели (ADR-0002)
     * @param durationMinutes длительность Типа встречи — Шаг стартов (ADR-0001)
     * @param busy занятые интервалы существующих Встреч той же даты
     * @param zone Пояс календаря (ADR-0004)
     * @param nowMinute «Сейчас» — серверные часы, усечённые до минуты (ADR-0004)
     * @param today «Сегодня» Окна записи — календарный день Пояса календаря
     */
    fun compute(
        date: LocalDate,
        intervals: List<AvailabilityInterval>,
        durationMinutes: Int,
        busy: List<BusyInterval>,
        zone: ZoneId,
        nowMinute: Instant,
        today: LocalDate,
    ): List<String> {
        // Окно записи (GLOSSARY): сегодня и следующие 13 календарных дней
        // Пояса календаря; прошедшие дни и дни вне окна — пустой starts
        if (date < today || date > today.plusDays(WINDOW_DAYS - 1L)) {
            return emptyList()
        }
        val starts = mutableListOf<String>()
        for (window in windowsOf(intervals)) {
            var start = window.first
            while (start + durationMinutes <= window.second) {
                val instant = startInstant(date, start, zone)
                if (instant != null &&
                    !instant.isBefore(nowMinute) &&
                    isFree(start, durationMinutes, busy)
                ) {
                    starts.add(Hhmm.ofMinutes(start))
                }
                start += durationMinutes
            }
        }
        return starts
    }

    /**
     * Сетка стартов дня (ADR-0001, ADR-0006): замощение окон Доступности Шагом
     * стартов, слот целиком в интервале, — без учёта занятости и «сейчас».
     * Используется и при перевалидации slot_off_grid на POST; несуществующие в
     * Поясе календаря локальные времена (разрыв DST) сетки не бывают (ADR-0004).
     */
    fun gridStarts(
        date: LocalDate,
        intervals: List<AvailabilityInterval>,
        durationMinutes: Int,
        zone: ZoneId,
    ): List<String> {
        val starts = mutableListOf<String>()
        for (window in windowsOf(intervals)) {
            var start = window.first
            while (start + durationMinutes <= window.second) {
                if (startInstant(date, start, zone) != null) {
                    starts.add(Hhmm.ofMinutes(start))
                }
                start += durationMinutes
            }
        }
        return starts
    }

    /**
     * Мгновение старта в Поясе календаря (ADR-0004): несуществующее локальное
     * время после «прыжка вперёд» — null, старт не предлагается; неоднозначное
     * время «повторённого» часа — раннее вхождение (первый валидный офсет).
     */
    fun startInstant(
        date: LocalDate,
        startMinute: Int,
        zone: ZoneId,
    ): Instant? {
        val localStart = date.atStartOfDay().plusMinutes(startMinute.toLong())
        val validOffsets = zone.rules.getValidOffsets(localStart)
        if (validOffsets.isEmpty()) {
            return null
        }
        return localStart.toInstant(validOffsets.first())
    }

    /** Слот свободен, когда не пересекается ни с одной существующей Встречей. */
    private fun isFree(
        startMinute: Int,
        durationMinutes: Int,
        busy: List<BusyInterval>,
    ): Boolean = busy.none { startMinute < it.endMinute && it.startMinute < startMinute + durationMinutes }

    /** Интервалы дня как непрерывные окна: примыкающие интервалы слиты (ADR-0002). */
    private fun windowsOf(intervals: List<AvailabilityInterval>): List<Pair<Int, Int>> {
        val windows = mutableListOf<Pair<Int, Int>>()
        for (interval in intervals.sortedBy { Hhmm.toMinutes(it.start) }) {
            val from = Hhmm.toMinutes(interval.start)
            val to = Hhmm.toMinutes(interval.end)
            val last = windows.lastOrNull()
            if (last != null && from <= last.second) {
                windows[windows.size - 1] = last.first to maxOf(last.second, to)
            } else {
                windows.add(from to to)
            }
        }
        return windows
    }
}
