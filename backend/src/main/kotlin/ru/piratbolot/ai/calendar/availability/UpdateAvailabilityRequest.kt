package ru.piratbolot.ai.calendar.availability

/**
 * Запрос замены Доступности (ADR-0002); формат совпадает с ответом.
 * Дни и границы nullable: отсутствующее значение — та же ошибка данных,
 * что и пустое, и попадает в errors[] по полям.
 */
data class UpdateAvailabilityRequest(
    val timezone: String?,
    val monday: List<IntervalInput>?,
    val tuesday: List<IntervalInput>?,
    val wednesday: List<IntervalInput>?,
    val thursday: List<IntervalInput>?,
    val friday: List<IntervalInput>?,
    val saturday: List<IntervalInput>?,
    val sunday: List<IntervalInput>?,
)

/**
 * Граница интервала на входе; каноническую строку «HH:MM» проверяет сервер.
 */
data class IntervalInput(
    val start: String?,
    val end: String?,
)
