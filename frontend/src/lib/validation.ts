// Чистые правила валидации контракта (ADR-0005) — один источник для
// инлайн-проверки на экране и зеркала серверных правил.

import { hhmmToMinutes } from "@/lib/time";

export type FieldError = { field: string; code: string; message: string };

export type CreateMeetingTypeInput = {
  name: string;
  description: string;
  durationMinutes: number;
};

/** Правила Типа встречи: непустые после trim, лимиты 100/500, длительность 5–1440. */
export function validateMeetingTypeInput(input: CreateMeetingTypeInput): FieldError[] {
  const errors: FieldError[] = [];
  const name = input.name.trim();
  if (name.length === 0) {
    errors.push({ field: "name", code: "empty", message: "Введите название" });
  } else if (name.length > 100) {
    errors.push({ field: "name", code: "too_long", message: "Название — максимум 100 символов" });
  }
  const description = input.description.trim();
  if (description.length === 0) {
    errors.push({ field: "description", code: "empty", message: "Введите описание" });
  } else if (description.length > 500) {
    errors.push({
      field: "description",
      code: "too_long",
      message: "Описание — максимум 500 символов",
    });
  }
  const duration = input.durationMinutes;
  if (!Number.isInteger(duration) || duration < 5 || duration > 1440) {
    errors.push({
      field: "durationMinutes",
      code: "invalid",
      message: "Длительность — целое число от 5 до 1440 минут",
    });
  }
  return errors;
}

/** Прагматичный шаблон почты (ADR-0003): один «@», домен с точкой, без пробелов. */
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Запрос подтверждения Записи (ADR-0005, ADR-0006). */
export type CreateMeetingInput = {
  meetingTypeId: string;
  date: string;
  startTime: string;
  guest: { name: string; email: string; comment?: string };
};

/**
 * Правила Данных гостя (ADR-0003) — зеркало серверных правил: экран сообщает
 * об ошибке до полёта запроса. Комментарий опционален: пустой после trim не
 * отправляется вовсе (прототип #21), слишком длинный — ошибка.
 */
export function validateGuestInput(values: {
  name: string;
  email: string;
  comment: string;
}): FieldError[] {
  const errors: FieldError[] = [];
  const name = values.name.trim();
  if (name.length === 0) {
    errors.push({ field: "guest.name", code: "empty", message: "Введите имя" });
  } else if (name.length > 100) {
    errors.push({ field: "guest.name", code: "too_long", message: "Имя — максимум 100 символов" });
  }
  const email = values.email.trim();
  if (email.length === 0) {
    errors.push({ field: "guest.email", code: "empty", message: "Введите почту" });
  } else if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.push({ field: "guest.email", code: "invalid", message: "Похоже, в почте опечатка" });
  }
  if (values.comment.trim().length > 500) {
    errors.push({
      field: "guest.comment",
      code: "too_long",
      message: "Комментарий — максимум 500 символов",
    });
  }
  return errors;
}

/**
 * errors[] из конверта → запись «поле → текст» для инлайн-отображения.
 * Без [stripPrefix] берутся все ошибки с полным именем поля; с ним — только
 * поля под префиксом (например «guest.»), и он отрезается: конверт адресует
 * вложенные поля целиком, а форме нужны её собственные имена.
 */
export function fieldErrorsToRecord<K extends string>(
  errors: FieldError[],
  stripPrefix?: string,
): Partial<Record<K, string>> {
  const record: Partial<Record<K, string>> = {};
  for (const error of errors) {
    if (stripPrefix !== undefined && !error.field.startsWith(stripPrefix)) {
      continue;
    }
    const field = stripPrefix === undefined ? error.field : error.field.slice(stripPrefix.length);
    record[field as K] = error.message;
  }
  return record;
}

/** Порядок дней недели на проводе: понедельник — первый (ADR-0002). */
export type WeekdayKey =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export const WEEKDAY_KEYS: WeekdayKey[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

/** Интервал доступности — «HH:MM»; «24:00» допустим только как конец (ADR-0002). */
export type IntervalInput = { start: string; end: string };

/** Доступность — интервалы семи дней в Поясе календаря (ADR-0002). */
export type AvailabilityInput = { timezone: string } & Record<WeekdayKey, IntervalInput[]>;

const START_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Правила Доступности (ADR-0002, ADR-0005): границы «HH:MM» с «24:00» только
 * как конец, конец позже начала, пересечение интервалов дня — ошибка
 * (примыкание допустимо), Пояс календаря — известная IANA-строка. Зеркало
 * серверных правил: экран сообщает об ошибке до полёта запроса.
 */
export function validateAvailability(input: AvailabilityInput): FieldError[] {
  const errors: FieldError[] = [];
  if (!isValidTimeZone(input.timezone)) {
    errors.push({ field: "timezone", code: "invalid", message: "Неизвестный часовой пояс" });
  }
  WEEKDAY_KEYS.forEach((key) => {
    const intervals: IntervalInput[] = input[key];
    intervals.forEach((interval, intervalIndex) => {
      const field = `${key}[${intervalIndex}]`;
      const startValid = START_PATTERN.test(interval.start);
      const endValid = END_PATTERN.test(interval.end);
      if (!startValid) {
        errors.push({
          field: `${field}.start`,
          code: "invalid",
          message: "Начало — время «HH:MM»; «24:00» началом быть не может",
        });
      }
      if (!endValid) {
        errors.push({
          field: `${field}.end`,
          code: "invalid",
          message: "Конец — время «HH:MM»; «24:00» допустима только как конец",
        });
      }
      if (!startValid || !endValid) {
        return;
      }
      if (hhmmToMinutes(interval.start) >= hhmmToMinutes(interval.end)) {
        errors.push({ field, code: "order", message: "Конец должен быть позже начала" });
      }
    });
    // Пересечение — ошибка валидации; примыкание допустимо (ADR-0002).
    // Порядок в черновике произвольный — сверяем после сортировки.
    const ordered = [...intervals].sort((a, b) => hhmmToMinutes(a.start) - hhmmToMinutes(b.start));
    for (let index = 1; index < ordered.length; index += 1) {
      if (hhmmToMinutes(ordered[index].start) < hhmmToMinutes(ordered[index - 1].end)) {
        // Указываем на исходный индекс интервала в черновике владельца
        errors.push({
          field: `${key}[${intervals.indexOf(ordered[index])}]`,
          code: "overlap",
          message: "Интервал пересекается с другим",
        });
        break;
      }
    }
  });
  return errors;
}
