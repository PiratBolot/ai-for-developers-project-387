package ru.piratbolot.ai.calendar.api

/**
 * Слот невалиден по живому времени — перевалидация на POST по актуальному
 * «сейчас», Окну записи и сетке Доступности (ADR-0004, ADR-0006).
 * Обработчик превращает её в 422 по единому конверту ошибок (ADR-0005).
 */
class SlotRevalidationException(
    val code: String,
    message: String,
) : RuntimeException(message)
