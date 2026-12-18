// Сквозной браузерный E2E (тикет #30, ADR-0008): один happy-path на реальном
// стеке — Postgres + backend + собранный vite preview (стек поднимает
// scripts/e2e.mjs). Подготовка — прямые API-запросы: создаём Тип встречи,
// Доступность уже предзаполнена (Пн–Пт 09:00–17:00, Europe/Moscow).
// Ошибочные ветки (409/422/400) в E2E не гоняются — их закрывают
// интеграционные и компонентные слои.

import { expect, test, type Locator, type Page } from "@playwright/test";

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
// «Сегодня» Окна записи — календарный день Пояса календаря; локальный пояс
// браузера нигде не используется. Нужны, чтобы детерминированно выбрать день
// со Слотами и сверить дату/время/пояс на экране.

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

/** «Europe/Moscow (UTC+3)» — метка Пояса календаря на экране. */
function timeZoneLabel(timeZone: string, now: number): string {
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
  const weekday = new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "UTC" }).format(utc);
  const day = String(utc.getUTCDate());
  const month = new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" }).format(utc);
  const label = `${weekday}, ${day} ${month}`;
  return page.getByRole("button", {
    name: new RegExp(`^${escapeRegExp(label).replaceAll(" ", "\\s")}.*есть Слоты$`),
  });
}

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
  await expect(resultPanel.getByText(timeZoneLabel(timezone, now))).toBeVisible();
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
