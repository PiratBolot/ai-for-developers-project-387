package ru.piratbolot.ai.calendar.availability

/**
 * Доступность — интервалы семи дней недели в Поясе календаря (ADR-0002).
 * Все семь дней обязательны; пустой список — день недоступен.
 */
data class Availability(
    val timezone: String,
    val monday: List<AvailabilityInterval>,
    val tuesday: List<AvailabilityInterval>,
    val wednesday: List<AvailabilityInterval>,
    val thursday: List<AvailabilityInterval>,
    val friday: List<AvailabilityInterval>,
    val saturday: List<AvailabilityInterval>,
    val sunday: List<AvailabilityInterval>,
) {
    /** Дни в порядке на проводе: понедельник — первый (ADR-0002). */
    fun daysInWireOrder(): List<List<AvailabilityInterval>> = listOf(monday, tuesday, wednesday, thursday, friday, saturday, sunday)
}
