// Сквозные браузерные E2E (тикеты #30 и #14, ADR-0008/0009): два happy-path на реальном
// стеке — Postgres + backend + собранный vite preview (стек поднимает
// scripts/e2e.mjs). Подготовка — прямые API-запросы: создаём Тип встречи,
// Доступность уже предзаполнена (Пн–Пт 09:00–17:00, Europe/Moscow).
// Ошибочные ветки (409/422/400) в E2E не гоняются — их закрывают
// интеграционные и компонентные слои.
// Второй сценарий (тикет #14, ADR-0009): Гость из другого пояса — слоты в поясе
// браузера, смена пояса в селекторе, подтверждение в двух поясах.

import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./fixtures/booking.js";

/** Backend для прямых запросов подготовки (прописывает scripts/e2e.mjs). */
const apiBase = process.env.E2E_API_URL ?? "http://127.0.0.1:8080/api/calendar";

/** Длительность Типа встречи — она же Шаг стартов Слотов (ADR-0001). */
const DURATION_MINUTES = 30;
const TYPE_NAME = "Обсуждение по проекту";
const TYPE_DESCRIPTION = "Сквозной сценарий: от выбора типа до подтверждения Записи";
const GUEST_NAME = "Гость E2E";
const GUEST_EMAIL = "guest@e2e.example";
const GUEST_COMMENT = "Пришлите материалы заранее";

// ——— Зеркала правил времени экрана (frontend/src/lib/time.ts, ADR-0004) ———
// «Сегодня» Окна записи и вычисления Слотов — в Поясе календаря; пояс браузера
// влияет только на отображение Гостю (ADR-0009) и в этих зеркалах не
// участвует. Нужны, чтобы детерминированно выбрать день со Слотами и сверить
// дату/время/пояс на экране.

function todayInZone(timeZone: string, now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

function addDays(date: string, days: number): string {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** Индекс дня недели даты: 0 — понедельник, 6 — воскресенье. */
function weekdayIndex(date: string): number {
  const utc = new Date(`${date}T00:00:00Z`);
  return (utc.getUTCDay() + 6) % 7;
}

/** Минуты от полуночи «сейчас» в Поясе календаря. */
function minutesInZone(timeZone: string, now: number): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return hour * 60 + minute;
}

function minutesToHhmm(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** «Europe/Moscow (UTC+3)» — метка пояса на указанный момент. */
function timeZoneLabel(timeZone: string, moment: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  }).formatToParts(moment);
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

/** «понедельник, 8 декабря» — дата на экране. */
function formatDateLong(date: string): string {
  const utc = new Date(`${date}T00:00:00Z`);
  return new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utc);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Regex для текста с Intl-датой: неразрывные пробелы на экране → \\s. */
function flexible(text: string): RegExp {
  return new RegExp(escapeRegExp(text).replaceAll(" ", "\\s"));
}

/** Regex на текст целиком; неразрывные пробелы Intl на экране → \\s. */
function exactly(text: string): RegExp {
  return new RegExp(`^${escapeRegExp(text).replaceAll(" ", "\\s")}$`);
}

/**
 * Детерминированный день Окна записи со Слотами (подсказка тикета #30):
 * первый будник, начиная с «сегодня» в Поясе календаря. Доступность
 * предзаполнена Пн–Пт 09:00–17:00, поэтому у будника Слоты есть всегда;
 * для «сегодня» держим запас в час — прошедшие старты не предлагаются
 * (ADR-0004), поздним днём берём следующий будник.
 */
function pickTargetDate(timeZone: string, now: number): string {
  const today = todayInZone(timeZone, now);
  for (let offset = 0; offset < 14; offset++) {
    const date = addDays(today, offset);
    if (weekdayIndex(date) > 4) {
      continue;
    }
    if (offset === 0 && minutesInZone(timeZone, now) > 16 * 60) {
      continue;
    }
    return date;
  }
  throw new Error("В Окне записи не нашлось будника со Слотами");
}

/** Чип дня в ленте Окна записи: день со Слотами не приглушён — метка чипа
 *  «пн, 8 дек. — есть Слоты» (frontend/src/components/book/DayStrip.tsx). */
function dayChipWithSlots(page: Page, date: string): Locator {
  const utc = new Date(`${date}T00:00:00Z`);
  const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "UTC" }).format(
    utc,
  );
  const day = String(utc.getUTCDate());
  const month = new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" }).format(utc);
  const label = `${weekday}, ${day} ${month}`;
  return page.getByRole("button", {
    name: new RegExp(`^${escapeRegExp(label).replaceAll(" ", "\\s")}.*есть Слоты$`),
  });
}

// Пояс браузера совпадает с Поясом календаря из seed (Europe/Moscow): основной
// сценарий идёт без второго пояса, а не по поясу машины (ADR-0009)
test.use({ timezoneId: "Europe/Moscow" });

test("Гость записывается на встречу — она появляется в Предстоящих у Владельца", async ({
  page,
}) => {
  // ——— Подготовка: Тип встречи прямым API-запросом (Доступность уже в seed) ———
  const availabilityResponse = await fetch(`${apiBase}/public/v1/availability`);
  expect(availabilityResponse.status).toBe(200);
  const { timezone } = (await availabilityResponse.json()) as { timezone: string };

  const createResponse = await fetch(`${apiBase}/public/v1/meeting-types`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: TYPE_NAME,
      description: TYPE_DESCRIPTION,
      durationMinutes: DURATION_MINUTES,
    }),
  });
  expect(createResponse.status).toBe(201);
  const { id: typeId } = (await createResponse.json()) as { id: string };

  const now = Date.now();
  const targetDate = pickTargetDate(timezone, now);

  // ——— Гость: выбор Типа встречи ———
  await page.goto("/book");
  await expect(page.getByRole("heading", { name: "Запись на встречу" })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(escapeRegExp(TYPE_NAME)) }).click();

  // ——— Гость: день Окна записи, вычисленный по тем же правилам (ADR-0004) ———
  const dayChip = dayChipWithSlots(page, targetDate);
  await expect(dayChip).toBeVisible();
  await dayChip.click();

  // ——— Гость: свободный Слот (кнопки «HH:MM» по возрастанию — берём первый) ———
  const slot = page.getByRole("button", { name: /^\d{2}:\d{2}$/ }).first();
  const startTime = (await slot.textContent())?.trim() ?? "";
  expect(startTime).toMatch(/^\d{2}:\d{2}$/);
  const endTime = minutesToHhmm(
    Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3)) + DURATION_MINUTES,
  );
  const slotsResponse = await fetch(
    `${apiBase}/public/v1/meeting-types/${typeId}/slots?date=${targetDate}`,
  );
  expect(slotsResponse.status).toBe(200);
  const slots = (await slotsResponse.json()) as { starts: string[]; startsAt: string[] };
  const meetingMoment = Date.parse(slots.startsAt[slots.starts.indexOf(startTime)]);
  await slot.click();

  // ——— Гость: Данные гостя и подтверждение Записи ———
  await page.getByLabel("Имя").fill(GUEST_NAME);
  await page.getByLabel("Почта").fill(GUEST_EMAIL);
  await page.getByLabel("Комментарий").fill(GUEST_COMMENT);
  await page.getByRole("button", { name: "Подтвердить Запись" }).click();

  // ——— Подтверждение: тип, дата, время и Пояс календаря (ADR-0005) ———
  // Пояс виден и в шапке экрана — проверяем внутри карточки результата
  const resultPanel = page.locator('[data-slot="card"]');
  await expect(resultPanel.getByText("Запись подтверждена")).toBeVisible();
  await expect(resultPanel.getByText(TYPE_NAME)).toBeVisible();
  await expect(resultPanel.getByText(flexible(formatDateLong(targetDate)))).toBeVisible();
  await expect(resultPanel.getByText(`${startTime}–${endTime}`)).toBeVisible();
  await expect(resultPanel.getByText(timeZoneLabel(timezone, meetingMoment))).toBeVisible();
  await expect(resultPanel.getByText(GUEST_NAME)).toBeVisible();

  // ——— Владелец: Встреча в Предстоящих — тип, дата/время, Данные гостя ———
  await page.getByRole("link", { name: "Предстоящие встречи" }).click();
  await expect(page.getByRole("heading", { name: "Предстоящие встречи" })).toBeVisible();
  const card = page.locator('[data-slot="card"]').filter({ hasText: GUEST_NAME });
  await expect(card).toBeVisible();
  await expect(card.getByText(TYPE_NAME)).toBeVisible();
  await expect(
    card.getByText(flexible(`${formatDateLong(targetDate)} · ${startTime}–${endTime}`)),
  ).toBeVisible();
  await expect(card.getByText(GUEST_EMAIL)).toBeVisible();
  await expect(card.getByText(GUEST_COMMENT)).toBeVisible();
});

// ——— Гость из другого пояса (ADR-0009) ———
// Зеркала форматирования Пояса гостя (frontend/src/lib/time.ts).

function formatTimeInZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

const BROWSER_ZONE = "Asia/Tokyo";
const CHOSEN_ZONE = "America/New_York";

test.describe("Гость из другого часового пояса", () => {
  // Пояс браузера задан явно — прогон не зависит от пояса машины
  test.use({ timezoneId: BROWSER_ZONE });

  test("видит слоты в поясе браузера, выбирает другой пояс и записывается", async ({
    page,
    bookingNow,
    bookingFetch,
  }) => {
    const typeName = "Встреча из другого пояса";
    const guestName = "Гость из другого пояса";

    // ——— Подготовка: Пояс календаря и Тип встречи прямыми API-запросами ———
    const availabilityResponse = await bookingFetch(`${apiBase}/public/v1/availability`);
    expect(availabilityResponse.status).toBe(200);
    const { timezone } = (await availabilityResponse.json()) as { timezone: string };
    expect(timezone).not.toBe(BROWSER_ZONE);
    expect(timezone).not.toBe(CHOSEN_ZONE);

    const createResponse = await bookingFetch(`${apiBase}/public/v1/meeting-types`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: typeName,
        description: "Сценарий Гостя с поясом браузера, отличным от Пояса календаря",
        durationMinutes: DURATION_MINUTES,
      }),
    });
    expect(createResponse.status).toBe(201);
    const { id: typeId } = (await createResponse.json()) as { id: string };

    const now = bookingNow;
    const targetDate = pickTargetDate(timezone, now);

    // Ожидаемый первый Слот — из ответа API: старт «HH:MM» Пояса календаря и момент
    const slotsResponse = await bookingFetch(
      `${apiBase}/public/v1/meeting-types/${typeId}/slots?date=${targetDate}`,
    );
    expect(slotsResponse.status).toBe(200);
    const slots = (await slotsResponse.json()) as { starts: string[]; startsAt: string[] };
    expect(slots.starts.length).toBeGreaterThan(0);
    const calendarStart = slots.starts[0];
    const calendarEnd = minutesToHhmm(
      Number(calendarStart.slice(0, 2)) * 60 + Number(calendarStart.slice(3)) + DURATION_MINUTES,
    );
    const startsAt = new Date(slots.startsAt[0]);
    const endsAt = new Date(startsAt.getTime() + DURATION_MINUTES * 60_000);
    // BookPage и TimeZonePicker подписывают пояса на момент первого показанного
    // Слота, ResultPanel — на начало выбранной Встречи (здесь выбираем первый Слот).
    const labelMoment = Date.parse(slots.startsAt[0]);

    // ——— Гость: Тип встречи и день Окна записи (лента — в днях Пояса календаря) ———
    await page.goto("/book");
    await page.getByRole("button", { name: new RegExp(escapeRegExp(typeName)) }).click();
    const dayChip = dayChipWithSlots(page, targetDate);
    await expect(dayChip).toBeVisible();
    await dayChip.click();

    // ——— Слоты в поясе браузера и подсказка с обоими поясами ———
    const calendarLabel = timeZoneLabel(timezone, labelMoment);
    await expect(
      page.getByText(
        `Время показано в вашем поясе: ${timeZoneLabel(BROWSER_ZONE, labelMoment)}. Пояс календаря: ${calendarLabel}.`,
      ),
    ).toBeVisible();
    const browserTime = formatTimeInZone(startsAt, BROWSER_ZONE);
    expect(browserTime).not.toBe(calendarStart);
    await expect(
      page.getByRole("button", { name: new RegExp(`^${browserTime}`) }).first(),
    ).toBeVisible();

    // ——— Смена пояса в селекторе: слоты пересчитываются на месте ———
    await page.getByRole("button", { name: "Сменить пояс" }).click();
    await page.getByRole("searchbox", { name: "Поиск пояса" }).fill("new york");
    const chosenLabel = timeZoneLabel(CHOSEN_ZONE, labelMoment);
    await page.getByRole("button", { name: chosenLabel }).click();
    await expect(
      page.getByText(
        `Время показано в вашем поясе: ${chosenLabel}. Пояс календаря: ${calendarLabel}.`,
      ),
    ).toBeVisible();
    const chosenTime = formatTimeInZone(startsAt, CHOSEN_ZONE);
    await page
      .getByRole("button", { name: new RegExp(`^${chosenTime}`) })
      .first()
      .click();

    // ——— Запись ———
    await page.getByLabel("Имя").fill(guestName);
    await page.getByLabel("Почта").fill("guest-tz@e2e.example");
    await page.getByRole("button", { name: "Подтвердить Запись" }).click();

    // ——— Подтверждение: время в выбранном Поясе гостя и в Поясе календаря ———
    const resultPanel = page.locator('[data-slot="card"]');
    await expect(resultPanel.getByText("Запись подтверждена")).toBeVisible();
    const guestDate = todayInZone(CHOSEN_ZONE, startsAt.getTime());
    // Строка даты целиком: дата Пояса календаря входит и в соседнюю строку подтверждения
    await expect(resultPanel.getByText(exactly(formatDateLong(guestDate)))).toBeVisible();
    await expect(
      resultPanel.getByText(
        `${chosenTime}–${formatTimeInZone(endsAt, CHOSEN_ZONE)} · ${timeZoneLabel(CHOSEN_ZONE, startsAt.getTime())}`,
      ),
    ).toBeVisible();
    await expect(resultPanel.getByText("В Поясе календаря")).toBeVisible();
    await expect(
      resultPanel.getByText(
        flexible(
          `${formatDateLong(targetDate)}, ${calendarStart}–${calendarEnd} · ${timeZoneLabel(timezone, startsAt.getTime())}`,
        ),
      ),
    ).toBeVisible();
  });
});
