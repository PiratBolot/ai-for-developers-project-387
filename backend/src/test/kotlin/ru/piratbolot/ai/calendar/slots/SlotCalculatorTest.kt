package ru.piratbolot.ai.calendar.slots

import ru.piratbolot.ai.calendar.availability.AvailabilityInterval
import ru.piratbolot.ai.calendar.meeting.BusyInterval
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * Чистая логика времени Слотов (ADR-0001, ADR-0002, ADR-0004) на фиксированных
 * часах: замощение окна Шагом стартов, слияние примыкающих интервалов,
 * вычитание Встреч, «сейчас» с минутой, Окно записи, границы суток и DST.
 */
class SlotCalculatorTest {
    private val zone: ZoneId = ZoneId.of("Europe/Moscow")
    private val today: LocalDate = LocalDate.of(2026, 12, 7)

    /** «Сейчас» задолго до всех тестовых дат — прошлое не мешает. */
    private val longAgo: Instant = Instant.parse("1999-01-01T00:00:00Z")

    @Test
    fun `tiles starts with the step equal to the type duration from the window start`() {
        // ADR-0001: интервал 10:15–12:00 при длительности 45 мин даёт 10:15 и 11:00; 11:45 — нет
        val starts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("10:15", "12:00")),
                durationMinutes = 45,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(listOf("10:15", "11:00"), starts)
    }

    @Test
    fun `merges touching intervals into continuous windows before tiling`() {
        // ADR-0002: примыкающие интервалы образуют непрерывное время — сетка
        // идёт от начала окна, а не по каждому интервалу отдельно
        val starts =
            SlotCalculator.compute(
                date = today,
                intervals =
                    listOf(
                        AvailabilityInterval("09:00", "10:15"),
                        AvailabilityInterval("10:15", "12:00"),
                    ),
                durationMinutes = 45,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(listOf("09:00", "09:45", "10:30", "11:15"), starts)
    }

    @Test
    fun `subtracts existing meetings but keeps a start right after a meeting`() {
        // GLOSSARY: Слот не пересекается с существующими Встречами; начинаться
        // сразу после окончания предыдущей встреча может
        val starts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("09:00", "17:00")),
                durationMinutes = 60,
                busy = listOf(BusyInterval(toMinute("10:00"), toMinute("11:00"))),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(listOf("09:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"), starts)
    }

    @Test
    fun `excludes a slot only when it overlaps a meeting, not when it touches it`() {
        // Встреча 09:30–10:30 пересекает слоты 09:00–10:00 и 10:00–11:00,
        // но слот 11:00–12:00 начинается сразу после её конца
        val starts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("09:00", "17:00")),
                durationMinutes = 60,
                busy = listOf(BusyInterval(toMinute("09:30"), toMinute("10:30"))),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(listOf("11:00", "12:00", "13:00", "14:00", "15:00", "16:00"), starts)
    }

    @Test
    fun `excludes starts before the current minute and offers the start exactly now`() {
        // ADR-0004: «сейчас» — серверные часы, усечённые до текущей минуты;
        // старт «ровно сейчас» предлагается до конца минуты
        // 16:00 Europe/Moscow = 13:00Z — ровно сейчас; 15:00 = 12:00Z — прошло
        val starts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("09:00", "17:00")),
                durationMinutes = 60,
                busy = emptyList(),
                zone = zone,
                nowMinute = Instant.parse("2026-12-07T13:00:00Z"),
                today = today,
            )

        assertEquals(listOf("16:00"), starts)
    }

    @Test
    fun `returns empty starts before today and after the booking window`() {
        // Окно записи (GLOSSARY): сегодня и следующие 13 дней Пояса календаря;
        // прошедшие дни и дни вне окна не предлагаются — пустой starts
        val intervals = listOf(AvailabilityInterval("09:00", "17:00"))

        val yesterday =
            SlotCalculator.compute(
                date = today.minusDays(1),
                intervals = intervals,
                durationMinutes = 60,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )
        val beyondWindow =
            SlotCalculator.compute(
                date = today.plusDays(14),
                intervals = intervals,
                durationMinutes = 60,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )
        val windowEdge =
            SlotCalculator.compute(
                date = today.plusDays(13),
                intervals = intervals,
                durationMinutes = 60,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(emptyList(), yesterday)
        assertEquals(emptyList(), beyondWindow)
        assertEquals(8, windowEdge.size)
    }

    @Test
    fun `does not offer slots crossing midnight and honours 24-00 as end`() {
        // «24:00» — допустимый конец интервала; слот не пересекает полночь
        // (ADR-0002, ADR-0004): 23:00–00:00 длительностью 60 влезает, 90 — нет
        val hourStarts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("23:00", "24:00")),
                durationMinutes = 60,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )
        val longStarts =
            SlotCalculator.compute(
                date = today,
                intervals = listOf(AvailabilityInterval("23:00", "24:00")),
                durationMinutes = 90,
                busy = emptyList(),
                zone = zone,
                nowMinute = longAgo,
                today = today,
            )

        assertEquals(listOf("23:00"), hourStarts)
        assertEquals(emptyList(), longStarts)
    }

    @Test
    fun `skips non-existent starts after a spring-forward gap`() {
        // ADR-0004: локальные времена, не существующие после «прыжка вперёд»,
        // не предлагаются; замощение идёт по существующим локальным временам
        val berlin = ZoneId.of("Europe/Berlin")
        val dstDay = LocalDate.of(2026, 3, 29) // воскресенье, 02:00 → 03:00

        val starts =
            SlotCalculator.compute(
                date = dstDay,
                intervals = listOf(AvailabilityInterval("01:00", "04:00")),
                durationMinutes = 60,
                busy = emptyList(),
                zone = berlin,
                nowMinute = Instant.parse("2026-03-29T00:00:00Z"),
                today = dstDay,
            )

        // 01:00 существует; 02:00 в разрыве — нет; 03:00 существует
        assertEquals(listOf("01:00", "03:00"), starts)
    }

    @Test
    fun `takes the earlier offset for ambiguous starts on the repeated hour`() {
        // ADR-0004: неоднозначные времена «повторённого» часа берут раннее
        // вхождение (дефолт java.time при overlap). Повторены локальные
        // 02:00–02:59: раннее вхождение 02:00 = 00:00Z — в прошлом; позднее
        // вхождение 02:00 = 01:00Z совпадало бы с «сейчас» и попало бы в выдачу
        val berlin = ZoneId.of("Europe/Berlin")
        val dstDay = LocalDate.of(2026, 10, 25) // воскресенье, 03:00 → 02:00

        val starts =
            SlotCalculator.compute(
                date = dstDay,
                intervals = listOf(AvailabilityInterval("02:00", "04:00")),
                durationMinutes = 30,
                busy = emptyList(),
                zone = berlin,
                nowMinute = Instant.parse("2026-10-25T01:00:00Z"),
                today = dstDay,
            )

        assertEquals(listOf("03:00", "03:30"), starts)
    }

    private fun toMinute(hhmm: String): Int {
        if (hhmm == "24:00") {
            return 24 * 60
        }
        return hhmm.substring(0, 2).toInt() * 60 + hhmm.substring(3, 5).toInt()
    }
}
