package ru.piratbolot.ai.calendar.slots

import java.time.Instant

/**
 * Выдача Слотов (ADR-0005): дата «YYYY-MM-DD», Пояс календаря, в котором
 * вычислены Слоты, и свободные старты «HH:MM» по возрастанию;
 * [startsAt] — те же старты как моменты времени в UTC (ISO-8601), в том же порядке.
 */
data class SlotsResponse(
    val date: String,
    val timezone: String,
    val starts: List<String>,
    val startsAt: List<Instant>,
)
