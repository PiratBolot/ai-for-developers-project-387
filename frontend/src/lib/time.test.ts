import { describe, expect, it } from "vitest";

import {
  addDays,
  bookingWindow,
  dayChipParts,
  formatDateLong,
  hhmmToMinutes,
  isContained,
  mergeAdjacent,
  minutesToHhmm,
  todayInZone,
  timeZoneLabel,
  weekdayIndex,
} from "./time";

// 2026-12-07T10:00Z — понедельник, 13:00 по Europe/Moscow
const NOW = Date.UTC(2026, 11, 7, 10, 0);

describe("todayInZone", () => {
  it("returns the calendar day in the calendar timezone, not the server zone", () => {
    // Локальная зона среды тестов не совпадает с Europe/Moscow — важен только пояс
    expect(todayInZone("Europe/Moscow", NOW)).toBe("2026-12-07");
  });

  it("rolls the day over at the calendar zone midnight", () => {
    // 2026-12-07T21:00Z = 2026-12-08 00:00 по Europe/Moscow
    expect(todayInZone("Europe/Moscow", Date.UTC(2026, 11, 7, 21, 0))).toBe("2026-12-08");
  });
});

describe("addDays", () => {
  it("adds days within a month and across month and year boundaries", () => {
    expect(addDays("2026-12-07", 13)).toBe("2026-12-20");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("bookingWindow", () => {
  it("returns 14 days starting from today in the calendar timezone", () => {
    const days = bookingWindow("Europe/Moscow", NOW);
    expect(days.length).toBe(14);
    expect(days[0]).toBe("2026-12-07");
    expect(days[13]).toBe("2026-12-20");
  });
});

describe("timeZoneLabel", () => {
  it("labels the calendar timezone with its offset", () => {
    expect(timeZoneLabel("Europe/Moscow", NOW)).toBe("Europe/Moscow (UTC+3)");
    expect(timeZoneLabel("Europe/London", NOW)).toBe("Europe/London (UTC+0)");
  });
});

describe("dayChipParts", () => {
  it("splits a date into weekday, day and month chip labels", () => {
    expect(dayChipParts("2026-12-07")).toEqual({ weekday: "пн", day: "7", month: "дек." });
  });
});

describe("formatDateLong", () => {
  it("formats a date as a long weekday-day-month label", () => {
    expect(formatDateLong("2026-12-07")).toBe("понедельник, 7 декабря");
    expect(formatDateLong("2026-12-13")).toBe("воскресенье, 13 декабря");
  });
});

describe("weekdayIndex", () => {
  it("maps the ISO week with Monday at 0", () => {
    expect(weekdayIndex("2026-12-07")).toBe(0);
    expect(weekdayIndex("2026-12-13")).toBe(6);
  });
});

describe("hhmmToMinutes / minutesToHhmm", () => {
  it("round-trips minute-of-day values including midnight as an end", () => {
    expect(hhmmToMinutes("09:30")).toBe(570);
    expect(hhmmToMinutes("24:00")).toBe(1440);
    expect(minutesToHhmm(570)).toBe("09:30");
    expect(minutesToHhmm(1440)).toBe("24:00");
  });
});

describe("mergeAdjacent", () => {
  it("merges adjacent and overlapping intervals, keeps disjoint ones", () => {
    expect(
      mergeAdjacent([
        { start: "10:00", end: "12:00" },
        { start: "09:00", end: "10:00" },
        { start: "13:00", end: "14:00" },
      ]),
    ).toEqual([
      { start: "09:00", end: "12:00" },
      { start: "13:00", end: "14:00" },
    ]);
  });

  it("keeps a 24:00 end as the day boundary", () => {
    expect(mergeAdjacent([{ start: "23:00", end: "24:00" }])).toEqual([
      { start: "23:00", end: "24:00" },
    ]);
  });
});

describe("isContained", () => {
  it("accepts a meeting covered by one window or by merged adjacent windows", () => {
    expect(isContained("10:00", "11:00", [{ start: "09:00", end: "17:00" }])).toBe(true);
    expect(
      isContained("10:00", "11:00", [
        { start: "09:00", end: "10:00" },
        { start: "10:00", end: "17:00" },
      ]),
    ).toBe(true);
  });

  it("rejects a meeting partially or fully outside the windows", () => {
    expect(isContained("10:00", "11:00", [{ start: "12:00", end: "17:00" }])).toBe(false);
    expect(isContained("09:00", "11:00", [{ start: "10:00", end: "17:00" }])).toBe(false);
    expect(isContained("10:00", "11:00", [])).toBe(false);
  });
});
