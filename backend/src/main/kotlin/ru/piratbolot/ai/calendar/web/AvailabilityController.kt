package ru.piratbolot.ai.calendar.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import ru.piratbolot.ai.calendar.availability.Availability
import ru.piratbolot.ai.calendar.availability.AvailabilityRepository
import ru.piratbolot.ai.calendar.availability.AvailabilityValidator
import ru.piratbolot.ai.calendar.availability.UpdateAvailabilityRequest

/**
 * Операции `/public/v1/availability` (ADR-0002, ADR-0005).
 */
@RestController
@RequestMapping("/public/v1/availability")
class AvailabilityController(
    private val repository: AvailabilityRepository,
) {
    /** Чтение Доступности: все семь дней обязательны, интервалы по возрастанию начала. */
    @GetMapping
    fun get(): Availability = repository.findAvailability()

    /** Атомарная полная замена недели и Пояса календаря; 200 — каноническое тело. */
    @PutMapping
    fun replace(
        @RequestBody request: UpdateAvailabilityRequest,
    ): Availability {
        val availability = AvailabilityValidator.canonical(request)
        repository.replaceAll(availability)
        return availability
    }
}
