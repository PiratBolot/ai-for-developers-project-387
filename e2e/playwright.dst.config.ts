// Детерминированная регрессия ожиданий самого E2E, не проверка backend DST.
import { defineConfig } from "@playwright/test";
import config from "./playwright.config.js";
import type { BookingCase } from "./tests/fixtures/booking.js";

const cases: Array<BookingCase & { name: string }> = [
  {
    name: "winter-neighbour",
    now: "2027-03-06T12:00:00Z",
    date: "2027-03-08",
    startsAt: "2027-03-08T06:00:00Z",
    offset: "UTC-5",
  },
  {
    name: "spring-DST",
    now: "2027-03-13T12:00:00Z",
    date: "2027-03-15",
    startsAt: "2027-03-15T06:00:00Z",
    offset: "UTC-4",
  },
  {
    name: "summer-neighbour",
    now: "2027-03-20T12:00:00Z",
    date: "2027-03-22",
    startsAt: "2027-03-22T06:00:00Z",
    offset: "UTC-4",
  },
  {
    name: "autumn-DST",
    now: "2027-11-06T12:00:00Z",
    date: "2027-11-08",
    startsAt: "2027-11-08T06:00:00Z",
    offset: "UTC-5",
  },
];

export default defineConfig<{ bookingCase: BookingCase }>({
  ...config,
  outputDir: "test-results-dst",
  reporter: [["list"]],
  testMatch: "booking.spec.ts",
  grep: /видит слоты в поясе браузера/,
  timeout: 15_000,
  use: { ...config.use, baseURL: "http://127.0.0.1:4173" },
  webServer: {
    command:
      "node ../frontend/node_modules/vite/bin/vite.js build && node ../frontend/node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort",
    cwd: "../frontend",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
  },
  projects: cases.map(({ name, ...bookingCase }) => ({
    name,
    use: { browserName: "chromium", bookingCase },
  })),
});
