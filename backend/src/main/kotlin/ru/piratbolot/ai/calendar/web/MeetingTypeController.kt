package ru.piratbolot.ai.calendar.web

import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import ru.piratbolot.ai.calendar.meetingtype.CreateMeetingTypeRequest
import ru.piratbolot.ai.calendar.meetingtype.MeetingType
import ru.piratbolot.ai.calendar.meetingtype.MeetingTypeRepository
import ru.piratbolot.ai.calendar.meetingtype.MeetingTypeValidator

/**
 * Операции `/public/v1/meeting-types` (ADR-0005).
 */
@RestController
@RequestMapping("/public/v1/meeting-types")
class MeetingTypeController(
    private val repository: MeetingTypeRepository,
) {
    @GetMapping
    fun list(): List<MeetingType> = repository.findAllOrderedByName()

    @PostMapping
    fun create(
        @RequestBody request: CreateMeetingTypeRequest,
    ): ResponseEntity<MeetingType> {
        val meetingType = MeetingTypeValidator.validated(request)
        repository.insert(meetingType)
        return ResponseEntity.status(HttpStatus.CREATED).body(meetingType)
    }
}
