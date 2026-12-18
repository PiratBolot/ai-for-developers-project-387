package ru.piratbolot.ai.calendar.api

/**
 * Ресурс не найден — превращается обработчиком в 404 по единому конверту
 * ошибок (ADR-0005): неизвестный Тип встречи.
 */
class NotFoundException(
    message: String,
    val code: String = "meeting_type_not_found",
) : RuntimeException(message)
