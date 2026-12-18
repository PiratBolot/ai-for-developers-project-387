package ru.piratbolot.ai.calendar.meeting

import com.fasterxml.jackson.annotation.JsonInclude

/**
 * Данные гостя (GLOSSARY, ADR-0003). Комментарий отсутствует на проводе, если
 * не введён: «не переписывать ввод молча» работает в обе стороны.
 */
data class Guest(
    val name: String,
    val email: String,
    @get:JsonInclude(JsonInclude.Include.NON_NULL)
    val comment: String?,
)
