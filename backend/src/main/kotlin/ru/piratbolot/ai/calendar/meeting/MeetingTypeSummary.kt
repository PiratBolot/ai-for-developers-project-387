package ru.piratbolot.ai.calendar.meeting

import java.util.UUID

/** Тип встречи в составе Встречи — id и название (ADR-0005). */
data class MeetingTypeSummary(
    val id: UUID,
    val name: String,
)
