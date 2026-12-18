package ru.piratbolot.ai.calendar.meeting

import java.util.UUID

/**
 * Встреча — подтверждённая Запись (GLOSSARY, ADR-0005): слот, тип и Данные
 * гостя; наивная пара времени — ровно то, что выбрал Гость (ADR-0006).
 */
data class Meeting(
    val id: UUID,
    val meetingType: MeetingTypeSummary,
    val date: String,
    val startTime: String,
    val endTime: String,
    val guest: Guest,
)
