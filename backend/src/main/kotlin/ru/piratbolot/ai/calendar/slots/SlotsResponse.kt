package ru.piratbolot.ai.calendar.slots

/**
 * Выдача Слотов (ADR-0005): дата «YYYY-MM-DD», Пояс календаря, в котором
 * вычислены Слоты, и свободные старты «HH:MM» по возрастанию.
 */
data class SlotsResponse(
    val date: String,
    val timezone: String,
    val starts: List<String>,
)
