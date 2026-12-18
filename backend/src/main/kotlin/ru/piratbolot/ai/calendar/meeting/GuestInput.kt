package ru.piratbolot.ai.calendar.meeting

import com.fasterxml.jackson.annotation.JsonProperty

/**
 * Данные гостя в запросе (ADR-0003). Поля nullable: отсутствующее значение —
 * та же ошибка данных, что и пустое. Комментарий опционален, но явные `""` и
 * `null` отвергаются — commentPresent отличает отсутствующее поле от явного
 * null, которые Джексон иначе не различить.
 */
data class GuestInput(
    val name: String?,
    val email: String?,
) {
    /** Комментарий как введён; null — поле отсутствует или явный null. */
    var comment: String? = null
        private set

    /** Поле comment присутствует в JSON (явный null — тоже присутствует). */
    var commentPresent: Boolean = false
        private set

    @JsonProperty("comment")
    fun unpackComment(value: String?) {
        comment = value
        commentPresent = true
    }
}
