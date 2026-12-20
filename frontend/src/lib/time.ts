// Правила времени на экране (ADR-0004, ADR-0009): единственный Пояс календаря —
// IANA-строка из Доступности; «сегодня» Окна записи — календарный день Пояса.
// Пояс гостя (браузер или выбранный вручную) влияет только на показ времени.

/** Сегодняшняя дата «YYYY-MM-DD» в Поясе календаря. */
export function todayInZone(timeZone: string, now: number = Date.now()): string {
  // en-CA форматирует дату как YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

/** Календарный день, сдвинутый на [days] дней вперёд. */
export function addDays(date: string, days: number): string {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** Окно записи (GLOSSARY): сегодня и следующие 13 дней Пояса календаря. */
export function bookingWindow(timeZone: string, now: number = Date.now()): string[] {
  const today = todayInZone(timeZone, now);
  return Array.from({ length: 14 }, (_, index) => addDays(today, index));
}

/** Метка пояса для экрана: «Europe/Moscow (UTC+3)». */
export function timeZoneLabel(timeZone: string, now: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  }).formatToParts(now);
  const raw = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(raw);
  if (!match) {
    return `${timeZone} (UTC+0)`;
  }
  const minutes = match[3] === undefined ? 0 : Number(match[3]);
  const offset =
    minutes === 0 ? `${match[1]}${Number(match[2])}` : `${match[1]}${Number(match[2])}:${match[3]}`;
  return `${timeZone} (UTC${offset})`;
}

/** Пояс браузера: IANA-строка или undefined, если браузер её не сообщил. */
export function readBrowserTimeZone(): string | undefined {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
}

/** Поддерживает ли среда этот IANA-пояс. */
export function isSupportedTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Пояс гостя по умолчанию: пояс браузера, а без него или без поддержки — Пояс календаря. */
export function defaultGuestZone(browserZone: string | undefined, calendarZone: string): string {
  return browserZone !== undefined && isSupportedTimeZone(browserZone) ? browserZone : calendarZone;
}

/** Время момента «HH:MM» в заданном поясе. */
export function formatTimeInZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

/** Календарная дата момента «YYYY-MM-DD» в заданном поясе. */
export function dateInZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(instant);
}

/** Разница в днях между двумя датами «YYYY-MM-DD» (to − from). */
function daysBetween(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000,
  );
}

const DAY_SHIFT_LABELS: Record<number, string> = {
  [-2]: "позавчера",
  [-1]: "вчера",
  1: "завтра",
  2: "послезавтра",
};

/**
 * Пометка дня слота: у слота даты [calendarDate] в Поясе календаря — «завтра»
 * или «вчера», если в Поясе гостя дата момента другая; иначе null. Смещение
 * поясов не превышает 26 часов, поэтому хватает ±2 дней.
 */
export function slotDayShiftLabel(
  instant: Date,
  guestZone: string,
  calendarDate: string,
): string | null {
  return DAY_SHIFT_LABELS[daysBetween(calendarDate, dateInZone(instant, guestZone))] ?? null;
}

/** Поддерживаемые IANA-пояса по алфавиту; [extra] — пояса, которые должны быть в списке. */
export function supportedTimeZones(extra: string[] = []): string[] {
  const zones = new Set(Intl.supportedValuesOf("timeZone"));
  zones.add("UTC");
  for (const zone of extra) {
    zones.add(zone);
  }
  return [...zones].sort();
}

/** Пояс в списке выбора: IANA-значение и метка «Asia/Tokyo (UTC+9)». */
export type TimeZoneOption = { value: string; label: string };

/** Поддерживаемые пояса с метками смещения на момент [now]. */
export function timeZoneOptions(extra: string[] = [], now: number = Date.now()): TimeZoneOption[] {
  return supportedTimeZones(extra).map((value) => ({ value, label: timeZoneLabel(value, now) }));
}

/** Поиск по названию или смещению: без регистра, «_» и пробел равнозначны («new york», «utc+9»). */
export function filterTimeZoneOptions(options: TimeZoneOption[], query: string): TimeZoneOption[] {
  const normalize = (text: string): string => text.toLowerCase().replaceAll("_", " ");
  const needle = normalize(query.trim());
  if (needle === "") {
    return options;
  }
  return options.filter((option) => normalize(option.label).includes(needle));
}

/** Подписи чипа дня: «пн», «7», «дек.». */
export function dayChipParts(date: string): { weekday: string; day: string; month: string } {
  const utc = new Date(`${date}T00:00:00Z`);
  return {
    weekday: new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "UTC" }).format(utc),
    day: String(utc.getUTCDate()),
    month: new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" }).format(utc),
  };
}

/** Дата для человека: «понедельник, 7 декабря» — подтверждение Записи. */
export function formatDateLong(date: string): string {
  const utc = new Date(`${date}T00:00:00Z`);
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc);
}

/** Индекс дня недели даты: 0 — понедельник, 6 — воскресенье (порядок ADR-0002). */
export function weekdayIndex(date: string): number {
  const utc = new Date(`${date}T00:00:00Z`);
  return (utc.getUTCDay() + 6) % 7;
}

/** Интервал «HH:MM» — форма интервала Доступности и Встречи на экране. */
export type Interval = { start: string; end: string };

/** Минуты от полуночи → «HH:MM»; 1440 → «24:00». */
export function minutesToHhmm(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/** «HH:MM» → минуты от полуночи; «24:00» → 1440 (допустим только как конец). */
export function hhmmToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Слияние примыкающих и пересекающихся интервалов дня в непрерывные окна
 * (ADR-0002) — та же семантика, что при вычислении Слотов (SlotCalculator):
 * примыкание допустимо и объединяется.
 */
export function mergeAdjacent(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => hhmmToMinutes(a.start) - hhmmToMinutes(b.start));
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && hhmmToMinutes(interval.start) <= hhmmToMinutes(last.end)) {
      last.end = minutesToHhmm(Math.max(hhmmToMinutes(last.end), hhmmToMinutes(interval.end)));
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/**
 * Лежит ли интервал [start, end) целиком в окнах Доступности (примыкания
 * слиты) — «Встреча накрыта новой неделей» для живого предупреждения
 * (ADR-0007). Зеркало семантики занятости SlotCalculator.
 */
export function isContained(start: string, end: string, intervals: Interval[]): boolean {
  const from = hhmmToMinutes(start);
  const to = hhmmToMinutes(end);
  return mergeAdjacent(intervals).some(
    (interval) => hhmmToMinutes(interval.start) <= from && to <= hhmmToMinutes(interval.end),
  );
}
