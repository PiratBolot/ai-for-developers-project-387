package ru.piratbolot.ai.calendar.meeting

/**
 * Занятый интервал существующей Встречи (GLOSSARY): минуты от полуночи той же
 * даты в Поясе календаря; Встречи не пересекают полночь, «24:00» — 1440.
 */
data class BusyInterval(
    val startMinute: Int,
    val endMinute: Int,
)
