// По умолчанию — реальный стек. test:dst повторяет тот же сценарий booking.spec.ts
// с фиксированными часами и HTTP-ответами, без backend/Postgres.
import { expect, test as base } from "@playwright/test";

export type BookingCase = {
  now: string;
  date: string;
  startsAt: string;
  offset: string;
};

export const test = base.extend<{
  bookingCase: BookingCase | null;
  bookingNow: number;
  bookingFetch: typeof fetch;
}>({
  bookingCase: [null, { option: true }],
  bookingNow: async ({ bookingCase }, use) => {
    await use(bookingCase === null ? Date.now() : Date.parse(bookingCase.now));
  },
  bookingFetch: async ({ page, bookingCase }, use) => {
    if (bookingCase === null) {
      await use(fetch);
      return;
    }

    await page.clock.setFixedTime(new Date(bookingCase.now));
    const timezone = "Europe/Moscow";
    let meetingType: Record<string, unknown> | undefined;
    const respond = (url: string, method: string, body?: string | null) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/availability") && method === "GET") {
        return { status: 200, json: { timezone, days: [] } };
      }
      if (pathname.endsWith("/meeting-types")) {
        if (method === "POST") {
          meetingType = { ...JSON.parse(body ?? "{}"), id: "00000000-0000-4000-8000-000000000014" };
          return { status: 201, json: meetingType };
        }
        return { status: 200, json: [meetingType] };
      }
      if (pathname.endsWith("/slots") && method === "GET") {
        const date = searchParams.get("date");
        const available = date === bookingCase.date;
        return {
          status: 200,
          json: {
            date,
            timezone,
            starts: available ? ["09:00", "09:30"] : [],
            startsAt: available
              ? [
                  bookingCase.startsAt,
                  new Date(Date.parse(bookingCase.startsAt) + 30 * 60_000).toISOString(),
                ]
              : [],
          },
        };
      }
      if (pathname.endsWith("/meetings") && method === "POST") {
        const input = JSON.parse(body ?? "{}");
        expect(input.date).toBe(bookingCase.date);
        expect(input.startTime).toBe("09:00");
        return {
          status: 201,
          json: {
            id: "00000000-0000-4000-8000-000000000022",
            meetingType,
            date: input.date,
            startTime: input.startTime,
            endTime: "09:30",
            timezone,
            guest: input.guest,
          },
        };
      }
      throw new Error(`Unexpected fixture request: ${method} ${url}`);
    };

    await page.route("**/api/calendar/**", async (route) => {
      const request = route.request();
      await route.fulfill(respond(request.url(), request.method(), request.postData()));
    });
    await use(async (input, init) => {
      const response = respond(String(input), init?.method ?? "GET", String(init?.body ?? ""));
      return new Response(JSON.stringify(response.json), {
        status: response.status,
        headers: { "Content-Type": "application/json" },
      });
    });

    // Независимый литерал подтверждает, какое смещение реально показал браузер.
    await expect(
      page.getByText(`America/New_York (${bookingCase.offset})`, { exact: false }),
    ).toBeVisible();
  },
});
