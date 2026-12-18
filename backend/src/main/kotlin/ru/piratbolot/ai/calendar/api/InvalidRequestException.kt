package ru.piratbolot.ai.calendar.api

/**
 * Ошибка данных запроса — превращается обработчиком в 400 по единому
 * конверту ошибок (ADR-0005).
 */
class InvalidRequestException(
    message: String,
    val errors: List<ApiFieldError> = emptyList(),
    val code: String = "validation_failed",
) : RuntimeException(message)
