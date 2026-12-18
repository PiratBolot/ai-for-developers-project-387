package ru.piratbolot.ai.calendar.availability

/**
 * Интервал доступности — «HH:MM» минутной гранулярности; «24:00» допустим
 * только как конец (ADR-0002).
 */
data class AvailabilityInterval(
    val start: String,
    val end: String,
)
