package ru.piratbolot.ai.calendar.meetingtype

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component
import java.sql.ResultSet
import java.util.UUID

/**
 * Хранилище Типов встреч (ADR-0005): список по названию asc, при равных — id asc.
 */
@Component
class MeetingTypeRepository(
    private val jdbcClient: JdbcClient,
) {
    fun findAllOrderedByName(): List<MeetingType> =
        jdbcClient
            .sql(
                """
                SELECT id, name, description, duration_minutes
                FROM meeting_type
                ORDER BY name ASC, id ASC
                """.trimIndent(),
            ).query(::mapRow)
            .list()

    /** Тип по id; null, если Типа встречи с таким id нет (ADR-0005). */
    fun findById(id: UUID): MeetingType? =
        jdbcClient
            .sql("SELECT id, name, description, duration_minutes FROM meeting_type WHERE id = :id")
            .param("id", id)
            .query(::mapRow)
            .optional()
            .orElse(null)

    fun insert(meetingType: MeetingType): MeetingType {
        jdbcClient
            .sql(
                """
                INSERT INTO meeting_type (id, name, description, duration_minutes)
                VALUES (:id, :name, :description, :duration_minutes)
                """.trimIndent(),
            ).param("id", meetingType.id)
            .param("name", meetingType.name)
            .param("description", meetingType.description)
            .param("duration_minutes", meetingType.durationMinutes)
            .update()
        return meetingType
    }

    private fun mapRow(
        rs: ResultSet,
        rowNumber: Int,
    ): MeetingType =
        MeetingType(
            id = rs.getObject("id", UUID::class.java),
            name = rs.getString("name"),
            description = rs.getString("description"),
            durationMinutes = rs.getInt("duration_minutes"),
        )
}
