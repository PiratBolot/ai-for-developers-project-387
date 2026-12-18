// Smoke-проверка деплоя: сценарий гостя и владельца по базовому URL
// (локальный контейнер или публичная ссылка Render/Railway).
// Использование: node scripts/smoke.mjs <base-url>
// Без зависимостей: только глобальный fetch (Node 26 из mise.toml).

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!base) {
  console.error("Укажите базовый URL: node scripts/smoke.mjs https://…");
  process.exit(1);
}

/** Дата в Europe/Moscow (таймзона доступности задаём сами ниже), YYYY-MM-DD. */
function dateInMoscow(offsetDays) {
  const shifted = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(shifted);
}

const failures = [];

function check(label, condition, detail = "") {
  const status = condition ? "ok" : "FAIL";
  console.log(`${status}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures.push(label);
}

async function call(path, init) {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text === "" ? null : JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

// 0. Статика фронтенда.
const page = await fetch(`${base}/`);
const html = await page.text();
check("GET / отвечает 200", page.status === 200, String(page.status));
check("GET / отдаёт HTML приложения", html.includes("<div id=\"root\">") || html.includes("script"));

// 1. Владелец задаёт доступность (все семь дней, Москва, 10:00–18:00).
const interval = [{ start: "10:00", end: "18:00" }];
const availability = {
  timezone: "Europe/Moscow",
  monday: interval,
  tuesday: interval,
  wednesday: interval,
  thursday: interval,
  friday: interval,
  saturday: interval,
  sunday: interval,
};
const putAvailability = await call("/api/calendar/public/v1/availability", {
  method: "PUT",
  body: JSON.stringify(availability),
});
check(
  "PUT availability — 200",
  putAvailability.status === 200,
  JSON.stringify(putAvailability.body),
);

// 2. Владелец создаёт тип встречи.
const type = await call("/api/calendar/public/v1/meeting-types", {
  method: "POST",
  body: JSON.stringify({
    name: `Smoke ${Date.now()}`,
    description: "Проверка деплоя",
    durationMinutes: 30,
  }),
});
check("POST meeting-types — 200/201", [200, 201].includes(type.status), JSON.stringify(type.body));
const typeId = type.body?.id;
check("Тип встречи получил id", typeof typeId === "string" && typeId.length > 0);

// 3. Гость смотрит свободные слоты на завтра.
const date = dateInMoscow(1);
const slots = await call(
  `/api/calendar/public/v1/meeting-types/${typeId}/slots?date=${date}`,
);
check("GET slots — 200", slots.status === 200, JSON.stringify(slots.body));
const start = slots.body?.starts?.[0];
check("Есть свободный слот", typeof start === "string", String(start));

// 4. Гость бронирует слот.
const booking = await call("/api/calendar/public/v1/meetings", {
  method: "POST",
  body: JSON.stringify({
    meetingTypeId: typeId,
    date,
    startTime: start,
    guest: { name: "Smoke Гость", email: "smoke@example.com" },
  }),
});
check("POST meetings (бронь) — 201", booking.status === 201, JSON.stringify(booking.body));

// 5. Повторное бронирование того же слота отклоняется.
const retry = await call("/api/calendar/public/v1/meetings", {
  method: "POST",
  body: JSON.stringify({
    meetingTypeId: typeId,
    date,
    startTime: start,
    guest: { name: "Smoke Гость 2", email: "smoke2@example.com" },
  }),
});
check(
  "Повторная бронь того же слота — 409",
  retry.status === 409,
  `status ${retry.status}, code ${retry.body?.code}`,
);

// 6. Встреча видна в списке владельца.
const meetings = await call("/api/calendar/public/v1/meetings");
const listed = meetings.body?.some?.((m) => m.id === booking.body?.id);
check("Встреча в списке владельца", meetings.status === 200 && listed === true);

console.log("");
if (failures.length > 0) {
  console.error(`Провалено проверок: ${failures.length}`);
  process.exit(1);
}
console.log(`Smoke OK: ${base}`);
