package ru.piratbolot.ai.calendar.meetingtype

/**
 * Запрос создания Типа встречи (ADR-0005); id генерирует сервер.
 * Поля nullable: отсутствующее значение — та же ошибка данных, что и пустое,
 * и попадает в errors[] по полям.
 */
data class CreateMeetingTypeRequest(
    val name: String?,
    val description: String?,
    val durationMinutes: Int?,
)
