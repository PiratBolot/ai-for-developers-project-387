package ru.piratbolot.ai.calendar.availability

import ru.piratbolot.ai.calendar.api.ApiFieldError
import ru.piratbolot.ai.calendar.api.InvalidRequestException
import java.time.DateTimeException
import java.time.ZoneId

/** Граница «HH:MM»: часы 00–23, минуты 00–59, минутная гранулярность (ADR-0002). */
private val HHMM = Regex("^([01][0-9]|2[0-3]):[0-5][0-9]$")

/** Полночь как конец интервала; началом быть не может (ADR-0002). */
private const val MIDNIGHT = "24:00"

private const val MINUTES_IN_DAY = 24 * 60

/** Порядок дней на проводе: понедельник — первый (ADR-0002). */
private val weekdayKeys: List<String> =
    listOf(
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
    )

/** Разобранная граница интервала; строки сохраняются для канонического ответа. */
private data class ParsedInterval(
    val interval: AvailabilityInterval,
    val startMinute: Int,
    val endMinute: Int,
    val index: Int,
)

/**
 * Правила Доступности (ADR-0002, ADR-0005): границы «HH:MM» с «24:00» только
 * как конец, конец позже начала, интервалы одного дня не пересекаются —
 * примыкание допустимо; Пояс календаря — известная IANA-строка. Все семь дней
 * обязательны. Ошибки всех полей собираются в errors[]; нарушение любого
 * правила отвергает запрос целиком. Успех даёт каноническое тело: интервалы
 * дня по возрастанию начала.
 */
object AvailabilityValidator {
    fun canonical(request: UpdateAvailabilityRequest): Availability {
        val errors = mutableListOf<ApiFieldError>()

        val timezone = request.timezone?.trim().orEmpty()
        if (!isKnownZone(timezone)) {
            errors +=
                ApiFieldError(
                    "timezone",
                    "invalid",
                    "Неизвестный часовой пояс — нужна IANA-строка, например «Europe/Moscow»",
                )
        }

        val requestDays: List<List<IntervalInput>?> =
            listOf(
                request.monday,
                request.tuesday,
                request.wednesday,
                request.thursday,
                request.friday,
                request.saturday,
                request.sunday,
            )
        val canonicalDays: List<List<AvailabilityInterval>> =
            weekdayKeys.zip(requestDays).map { (key, intervals) ->
                canonicalDay(key, intervals, errors)
            }

        if (errors.isNotEmpty()) {
            throw InvalidRequestException("Доступность заполнена с ошибками", errors)
        }

        return Availability(
            timezone = timezone,
            monday = canonicalDays[0],
            tuesday = canonicalDays[1],
            wednesday = canonicalDays[2],
            thursday = canonicalDays[3],
            friday = canonicalDays[4],
            saturday = canonicalDays[5],
            sunday = canonicalDays[6],
        )
    }

    private fun canonicalDay(
        key: String,
        intervals: List<IntervalInput>?,
        errors: MutableList<ApiFieldError>,
    ): List<AvailabilityInterval> {
        if (intervals == null) {
            errors +=
                ApiFieldError(
                    key,
                    "missing",
                    "День обязателен — укажите список интервалов (можно пустой)",
                )
            return emptyList()
        }
        val parsed: List<ParsedInterval> =
            intervals.mapIndexedNotNull { index, interval ->
                parseInterval(key, index, interval, errors)
            }
        // Пересечение — ошибка валидации; примыкание допустимо (ADR-0002).
        // Порядок на входе произвольный — сверяем после сортировки.
        val ordered = parsed.sortedBy { it.startMinute }
        for (index in 1 until ordered.size) {
            if (ordered[index].startMinute < ordered[index - 1].endMinute) {
                errors +=
                    ApiFieldError(
                        "$key[${ordered[index].index}]",
                        "overlap",
                        "Интервал пересекается с другим",
                    )
                break
            }
        }
        // Канонический порядок — по возрастанию начала, при равных — по концу (ADR-0002).
        return parsed
            .sortedWith(compareBy({ it.startMinute }, { it.endMinute }))
            .map { it.interval }
    }

    private fun parseInterval(
        key: String,
        index: Int,
        interval: IntervalInput,
        errors: MutableList<ApiFieldError>,
    ): ParsedInterval? {
        val startMinute = boundMinute(interval.start, allowMidnight = false)
        val endMinute = boundMinute(interval.end, allowMidnight = true)
        if (startMinute == null) {
            errors +=
                ApiFieldError(
                    "$key[$index].start",
                    "invalid",
                    "Начало — время «HH:MM»; «24:00» началом быть не может",
                )
        }
        if (endMinute == null) {
            errors +=
                ApiFieldError(
                    "$key[$index].end",
                    "invalid",
                    "Конец — время «HH:MM»; «24:00» допустима только как конец",
                )
        }
        if (startMinute != null && endMinute != null && startMinute >= endMinute) {
            errors +=
                ApiFieldError(
                    "$key[$index]",
                    "order",
                    "Конец должен быть позже начала",
                )
            return null
        }
        if (startMinute == null || endMinute == null) {
            return null
        }
        return ParsedInterval(
            interval =
                AvailabilityInterval(
                    start = requireNotNull(interval.start),
                    end = requireNotNull(interval.end),
                ),
            startMinute = startMinute,
            endMinute = endMinute,
            index = index,
        )
    }

    /** «HH:MM» → минуты от полуночи; «24:00» → 1440, только как конец. */
    private fun boundMinute(
        value: String?,
        allowMidnight: Boolean,
    ): Int? {
        if (value == null) {
            return null
        }
        if (value == MIDNIGHT) {
            return if (allowMidnight) MINUTES_IN_DAY else null
        }
        if (!HHMM.matches(value)) {
            return null
        }
        return value.substring(0, 2).toInt() * 60 + value.substring(3, 5).toInt()
    }

    private fun isKnownZone(timezone: String): Boolean =
        try {
            ZoneId.of(timezone)
            true
        } catch (_: DateTimeException) {
            false
        }
}
