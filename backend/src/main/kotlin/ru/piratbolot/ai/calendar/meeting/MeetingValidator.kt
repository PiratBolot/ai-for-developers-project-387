package ru.piratbolot.ai.calendar.meeting

import ru.piratbolot.ai.calendar.api.ApiFieldError
import ru.piratbolot.ai.calendar.api.InvalidRequestException
import java.time.DateTimeException
import java.time.LocalDate
import java.util.UUID

/** Дата «YYYY-MM-DD» (ADR-0005). */
private val DATE_PATTERN = Regex("^\\d{4}-\\d{2}-\\d{2}$")

/** Старт «HH:MM»; «24:00» стартом не бывает (ADR-0002). */
private val START_PATTERN = Regex("^([01][0-9]|2[0-3]):[0-5][0-9]$")

/** Прагматичный шаблон почты (ADR-0003): один «@», домен с точкой, без пробелов. */
private val EMAIL_PATTERN = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

/** Максимум длины почты (ADR-0003). */
private const val EMAIL_MAX_LENGTH = 254

/**
 * Правила Данных гостя и Слота запроса (ADR-0003, ADR-0005): имя непустое
 * после trim ≤ 100, почта по прагматичному шаблону ≤ 254, Комментарий опционален
 * (явные `""` и `null` отвергаются), дата и старт — в формате на проводе. Ошибки
 * всех полей собираются в errors[]; нарушение любого правила отвергает запрос
 * целиком. Успех даёт разобранные значения: trim строк, дату и id типа.
 */
object MeetingValidator {
    /** Разобранный запрос: значения уже trim и приведены к типам домена. */
    data class Validated(
        val meetingTypeId: UUID,
        val date: LocalDate,
        val startTime: String,
        val guest: Guest,
    )

    fun validated(request: CreateMeetingRequest): Validated {
        val errors = mutableListOf<ApiFieldError>()

        val meetingTypeId = meetingTypeId(request.meetingTypeId, errors)
        val date = date(request.date, errors)
        val startTime = startTime(request.startTime, errors)
        val guest = guest(request.guest, errors)

        if (errors.isNotEmpty()) {
            throw InvalidRequestException("Данные Записи заполнены с ошибками", errors)
        }
        return Validated(
            meetingTypeId = requireNotNull(meetingTypeId),
            date = requireNotNull(date),
            startTime = requireNotNull(startTime),
            guest = requireNotNull(guest),
        )
    }

    private fun meetingTypeId(
        value: String?,
        errors: MutableList<ApiFieldError>,
    ): UUID? {
        if (value.isNullOrBlank()) {
            errors += ApiFieldError("meetingTypeId", "missing", "Укажите Тип встречи")
            return null
        }
        return try {
            UUID.fromString(value)
        } catch (_: IllegalArgumentException) {
            errors += ApiFieldError("meetingTypeId", "invalid", "Тип встречи указан неверно")
            null
        }
    }

    private fun date(
        value: String?,
        errors: MutableList<ApiFieldError>,
    ): LocalDate? {
        if (value == null) {
            errors += ApiFieldError("date", "missing", "Укажите дату")
            return null
        }
        val fieldError = ApiFieldError("date", "invalid", "Дата должна быть в формате YYYY-MM-DD")
        if (!DATE_PATTERN.matches(value)) {
            errors += fieldError
            return null
        }
        return try {
            LocalDate.parse(value)
        } catch (_: DateTimeException) {
            errors += fieldError
            null
        }
    }

    private fun startTime(
        value: String?,
        errors: MutableList<ApiFieldError>,
    ): String? {
        if (value == null) {
            errors += ApiFieldError("startTime", "missing", "Укажите время")
            return null
        }
        if (!START_PATTERN.matches(value)) {
            errors += ApiFieldError("startTime", "invalid", "Время должно быть в формате HH:MM")
            return null
        }
        return value
    }

    private fun guest(
        input: GuestInput?,
        errors: MutableList<ApiFieldError>,
    ): Guest? {
        if (input == null) {
            errors += ApiFieldError("guest", "missing", "Укажите Данные гостя")
            return null
        }
        val name = input.name?.trim().orEmpty()
        when {
            name.isEmpty() -> errors += ApiFieldError("guest.name", "empty", "Введите имя")
            name.length > 100 -> errors += ApiFieldError("guest.name", "too_long", "Имя — максимум 100 символов")
        }
        val email = input.email?.trim().orEmpty()
        when {
            email.isEmpty() ->
                errors += ApiFieldError("guest.email", "empty", "Введите почту")
            email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.matches(email) ->
                errors += ApiFieldError("guest.email", "invalid", "Похоже, в почте опечатка")
        }
        var comment: String? = null
        if (input.commentPresent) {
            val trimmed = input.comment?.trim().orEmpty()
            when {
                trimmed.isEmpty() ->
                    errors +=
                        ApiFieldError("guest.comment", "empty", "Комментарий пуст — уберите его или напишите текст")
                trimmed.length > 500 ->
                    errors += ApiFieldError("guest.comment", "too_long", "Комментарий — максимум 500 символов")
                else -> comment = trimmed
            }
        }
        return Guest(name = name, email = email, comment = comment)
    }
}
