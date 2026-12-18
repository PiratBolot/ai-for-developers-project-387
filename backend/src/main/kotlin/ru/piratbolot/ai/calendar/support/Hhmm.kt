package ru.piratbolot.ai.calendar.support

/**
 * Время на проводе «HH:MM» ↔ минуты от полуночи (ADR-0004, ADR-0005) —
 * единый парсер/форматтер домена. «24:00» — допустимый конец интервала
 * и Встречи (ADR-0002, ADR-0006), значит 1440 минут; началом и стартом
 * Слота полночь быть не может — это проверяют валидаторы формата.
 */
object Hhmm {
    /** Полночь на проводе — только конец интервала (ADR-0002). */
    const val MIDNIGHT = "24:00"

    /** Полночь в минутах: «24:00» — ровно столько. */
    const val MINUTES_IN_DAY = 24 * 60

    /** «HH:MM» → минуты от полуночи; «24:00» → 1440. */
    fun toMinutes(hhmm: String): Int {
        if (hhmm == MIDNIGHT) {
            return MINUTES_IN_DAY
        }
        return hhmm.substring(0, 2).toInt() * 60 + hhmm.substring(3, 5).toInt()
    }

    /** Минуты от полуночи → «HH:MM»; 1440 → «24:00». */
    fun ofMinutes(minute: Int): String = "%02d:%02d".format(minute / 60, minute % 60)
}
