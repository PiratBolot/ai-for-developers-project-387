package ru.piratbolot.ai.calendar.support

import java.time.Clock
import java.time.Instant
import java.time.ZoneId

/**
 * Часы с управляемым «сейчас» (ADR-0004): интеграционные тесты двигают время
 * между шагами сценария — детерминированный конвейер проверок POST.
 */
class TestClock(
    private var current: Instant,
    private val zoneId: ZoneId,
) : Clock() {
    override fun instant(): Instant = current

    override fun getZone(): ZoneId = zoneId

    override fun withZone(zone: ZoneId): Clock = TestClock(current, zone)

    /** Переводит «сейчас» — тест двигает время между шагами сценария. */
    fun set(instant: Instant) {
        current = instant
    }
}
