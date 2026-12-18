package ru.piratbolot.ai.calendar.meetingtype

import java.util.UUID

/**
 * Тип встречи — то, на что Гость записывается (GLOSSARY, ADR-0005).
 */
data class MeetingType(
    val id: UUID,
    val name: String,
    val description: String,
    val durationMinutes: Int,
)
