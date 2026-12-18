package ru.piratbolot.ai.calendar.meetingtype

import ru.piratbolot.ai.calendar.api.ApiFieldError
import ru.piratbolot.ai.calendar.api.InvalidRequestException
import ru.piratbolot.ai.calendar.support.UuidV7

/** Postgres хранит text без нулевых символов — U+0000 ошибка данных, а не 500. */
private const val NUL = '\u0000'

/**
 * Правила Типа встречи (ADR-0005): непустое после trim, лимиты 100/500,
 * длительность 5–1440. Ошибки всех полей собираются в errors[]; нарушение
 * любого правила отвергает запрос целиком. Успех даёт созданный Тип с
 * серверным id (UUIDv7).
 */
object MeetingTypeValidator {
    fun validated(request: CreateMeetingTypeRequest): MeetingType {
        val name = request.name?.trim().orEmpty()
        val description = request.description?.trim().orEmpty()
        val durationMinutes = request.durationMinutes

        val errors =
            buildList {
                when {
                    name.isEmpty() -> add(ApiFieldError("name", "empty", "Введите название"))
                    name.contains(NUL) -> add(ApiFieldError("name", "nul_character", "Название содержит нулевой символ"))
                    name.length > 100 -> add(ApiFieldError("name", "too_long", "Название — максимум 100 символов"))
                }
                when {
                    description.isEmpty() -> add(ApiFieldError("description", "empty", "Введите описание"))
                    description.contains(NUL) -> {
                        add(ApiFieldError("description", "nul_character", "Описание содержит нулевой символ"))
                    }
                    description.length > 500 -> {
                        add(ApiFieldError("description", "too_long", "Описание — максимум 500 символов"))
                    }
                }
                if (durationMinutes == null || durationMinutes !in 5..1440) {
                    add(
                        ApiFieldError(
                            field = "durationMinutes",
                            code = "invalid",
                            message = "Длительность — целое число от 5 до 1440 минут",
                        ),
                    )
                }
            }
        if (errors.isNotEmpty()) {
            throw InvalidRequestException("Данные Типа встречи заполнены с ошибками", errors)
        }

        return MeetingType(
            id = UuidV7.generate(),
            name = name,
            description = description,
            durationMinutes = requireNotNull(durationMinutes),
        )
    }
}
