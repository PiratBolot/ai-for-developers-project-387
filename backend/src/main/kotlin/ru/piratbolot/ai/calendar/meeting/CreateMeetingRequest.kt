package ru.piratbolot.ai.calendar.meeting

/**
 * Запрос подтверждения Записи (ADR-0005); id Встречи генерирует сервер.
 * Поля nullable: отсутствующее значение — та же ошибка данных, что и пустое,
 * и попадает в errors[] по полям.
 */
data class CreateMeetingRequest(
    val meetingTypeId: String?,
    val date: String?,
    val startTime: String?,
    val guest: GuestInput?,
)
