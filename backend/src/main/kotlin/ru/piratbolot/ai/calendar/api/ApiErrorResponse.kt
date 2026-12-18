package ru.piratbolot.ai.calendar.api

import com.fasterxml.jackson.annotation.JsonInclude

/**
 * Ошибка одного поля — элемент errors[] единого конверта ошибок (ADR-0005).
 */
data class ApiFieldError(
    val field: String,
    val code: String,
    val message: String,
)

/**
 * Единый конверт ошибок (ADR-0005): { code, message, errors? }.
 * errors отсутствует, когда деталей по полям нет (например, malformed JSON).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
data class ApiErrorResponse(
    val code: String,
    val message: String,
    val errors: List<ApiFieldError>? = null,
)
