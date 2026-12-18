package ru.piratbolot.ai.calendar.api

/**
 * Конфликт занятости (GLOSSARY, ADR-0006): выбранный Слот пересекается с
 * существующей Встречей. Обработчик превращает её в 409 slot_conflict без
 * errors[] — конфликт не ошибка поля, а данных о чужой Встрече в теле нет.
 */
class SlotConflictException : RuntimeException("Выбранное время уже занято")
