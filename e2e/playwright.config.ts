// Конфиг E2E (тикет #30, ADR-0008): один headless Chromium, happy-path
// сценарии (основной и Гость из другого пояса, ADR-0009). Стек поднимает
// scripts/e2e.mjs — адрес собранного vite preview приходит окружением
// (E2E_BASE_URL); без него — дефолт локального прогона
// `pnpm --filter @call-calendar/e2e test` против стека на дефолтных портах.
import { defineConfig } from "@playwright/test";

const evidence = process.env.E2E_EVIDENCE === "1";

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: true,
  // Сценарии идут по очереди в одном воркере — E2E не про параллельность (ADR-0008)
  workers: 1,
  fullyParallel: false,
  reporter: evidence ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173",
    headless: true,
    trace: evidence ? "on" : "retain-on-failure",
    screenshot: evidence ? "on" : "only-on-failure",
  },
  // Один headless Chromium — мультибраузер вне скоупа спеки
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
