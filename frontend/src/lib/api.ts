// Шов экранов и сгенерированного SDK (@call-calendar/api-client).
// Ошибки — единый конверт { code, message, errors? } (ADR-0005).

import {
  PublicV1Client,
  type Availability,
  type Meeting,
  type MeetingType,
  type SlotsResponse,
} from "@call-calendar/api-client";

import type {
  AvailabilityInput,
  CreateMeetingInput,
  CreateMeetingTypeInput,
  FieldError,
} from "@/lib/validation";

/** Тип встречи — DTO контракта (ADR-0005). */
export type MeetingTypeDto = MeetingType;

/** Доступность — DTO контракта (ADR-0002). */
export type AvailabilityDto = Availability;

/** Слоты дня — DTO контракта (ADR-0005). */
export type SlotsDto = SlotsResponse;

/** Встреча — DTO контракта (ADR-0005, ADR-0006). */
export type MeetingDto = Meeting;

/** Ошибка API с телом-конвертом: статус + { code, message, errors? }. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors?: FieldError[];

  constructor(status: number, code: string, message: string, errors?: FieldError[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

// Dev — vite-прокси `/api`; в деплое фронт и API на одном домене. SDK собирает
// URL через new URL() — endpoint обязан быть абсолютным (относительный падает
// с «Invalid URL» до сети), и в браузере отклоняет http без явного разрешения:
// локальный прогон и E2E живут на http (dev-прокси, vite preview), в деплое
// https — флаг там ни на что не влияет. Тот же origin, что у страницы: запросы
// идут через прокси dev-сервера и `vite preview` (E2E), как и раньше.
const endpoint = `${window.location.origin}/api/calendar`;
const client = new PublicV1Client(endpoint, {
  endpoint,
  allowInsecureConnection: true,
});

/** 422 — перевалидация времени на POST (ADR-0004, ADR-0006). */
const REVALIDATION_CODES = new Set(["slot_in_past", "slot_outside_window", "slot_off_grid"]);

/** Статус ошибки POST /meetings восстанавливается по коду конверта. */
function meetingErrorStatus(code: string): number {
  if (code === "meeting_type_not_found") {
    return 404;
  }
  if (REVALIDATION_CODES.has(code)) {
    return 422;
  }
  if (code === "slot_conflict") {
    return 409;
  }
  return 400;
}

/** Список Типов встреч, отсортированный по названию (сортирует сервер). */
export async function listMeetingTypes(): Promise<MeetingTypeDto[]> {
  return client.listMeetingTypes();
}

/** Создание Типа встречи; id генерирует сервер (UUIDv7). 400 — ошибки полей. */
export async function createMeetingType(input: CreateMeetingTypeInput): Promise<MeetingTypeDto> {
  const result = await client.createMeetingType(input);
  if ("code" in result) {
    throw new ApiError(400, result.code, result.message, result.errors);
  }
  return result;
}

/** Чтение Доступности: все семь дней обязательны, интервалы по возрастанию начала (сортирует сервер). */
export async function getAvailability(): Promise<AvailabilityDto> {
  return client.getAvailability();
}

/** Атомарная полная замена недели и Пояса календаря; 400 — ошибки полей (ADR-0002). */
export async function putAvailability(input: AvailabilityInput): Promise<AvailabilityDto> {
  const result = await client.replaceAvailability(input);
  if ("code" in result) {
    throw new ApiError(400, result.code, result.message, result.errors);
  }
  return result;
}

/** Слоты дня для Типа встречи (GLOSSARY): Доступность минус Встречи минус
 *  прошедшие старты; вне Окна записи — пустой starts (ADR-0001, ADR-0004). */
export async function listSlots(typeId: string, date: string): Promise<SlotsDto> {
  const result = await client.listSlots(typeId, date);
  if ("starts" in result) {
    return result;
  }
  // 404 — неизвестный Тип встречи, 400 — кривая дата (ADR-0005);
  // сгенерированный клиент не отдаёт статус — восстанавливаем по коду конверта.
  throw new ApiError(
    result.code === "meeting_type_not_found" ? 404 : 400,
    result.code,
    result.message,
  );
}

/** Подтверждение Записи: 201 — полная Встреча (ADR-0005, ADR-0006).
 *  400 — ошибки Данных гостя, 404 — неизвестный Тип встречи, 422 —
 *  перевалидация времени, 409 — Конфликт занятости. */
export async function createMeeting(input: CreateMeetingInput): Promise<MeetingDto> {
  const result = await client.createMeeting(input);
  if ("code" in result) {
    throw new ApiError(meetingErrorStatus(result.code), result.code, result.message, result.errors);
  }
  return result;
}

/** Предстоящие встречи (GLOSSARY): будущие Встречи всех Типов одним списком
 *  по времени старта; время «как записано» (ADR-0005, ADR-0007). Сортирует
 *  сервер, ошибок кроме стандартных нет. */
export async function listMeetings(): Promise<MeetingDto[]> {
  return client.listMeetings();
}
