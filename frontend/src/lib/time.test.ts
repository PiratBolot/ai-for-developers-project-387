import { describe, expect, it } from "vitest";

import {
  addDays,
  bookingWindow,
  dateInZone,
  dayChipParts,
  defaultGuestZone,
  filterTimeZoneOptions,
  formatDateLong,
  formatTimeInZone,
  hhmmToMinutes,
  isContained,
  mergeAdjacent,
  minutesToHhmm,
  slotDayShiftLabel,
  supportedTimeZones,
  timeZoneOptions,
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

describe("defaultGuestZone", () => {
  it("uses the browser zone when it is supported", () => {
    expect(defaultGuestZone("Asia/Tokyo", "Europe/Moscow")).toBe("Asia/Tokyo");
  });

  it("falls back to the calendar zone when the browser reports no zone", () => {
    expect(defaultGuestZone(undefined, "Europe/Moscow")).toBe("Europe/Moscow");
  });

  it("falls back to the calendar zone when the browser zone is not supported", () => {
    expect(defaultGuestZone("Mars/Olympus_Mons", "Europe/Moscow")).toBe("Europe/Moscow");
  });
});

describe("formatTimeInZone", () => {
  it("formats the instant as HH:MM in the given zone", () => {
    const instant = new Date("2026-12-07T06:00:00Z");
    expect(formatTimeInZone(instant, "Europe/Moscow")).toBe("09:00");
    expect(formatTimeInZone(instant, "Asia/Tokyo")).toBe("15:00");
    expect(formatTimeInZone(instant, "America/New_York")).toBe("01:00");
  });

  it("shows midnight as 00:00, not 24:00", () => {
    expect(formatTimeInZone(new Date("2026-12-07T21:00:00Z"), "Europe/Moscow")).toBe("00:00");
  });

  it("applies the offset in force at the instant across a DST transition", () => {
    // Europe/Berlin: 2027-03-28 в 01:00Z часы идут вперёд, +01:00 → +02:00
    expect(formatTimeInZone(new Date("2027-03-28T00:30:00Z"), "Europe/Berlin")).toBe("01:30");
    expect(formatTimeInZone(new Date("2027-03-28T01:30:00Z"), "Europe/Berlin")).toBe("03:30");
  });
});

describe("dateInZone", () => {
  it("returns the calendar day of the instant in the given zone", () => {
    const instant = new Date("2026-12-07T21:00:00Z");
    expect(dateInZone(instant, "Europe/Moscow")).toBe("2026-12-08");
    expect(dateInZone(instant, "America/New_York")).toBe("2026-12-07");
  });
});

describe("slotDayShiftLabel", () => {
  // Слот календаря 2026-12-07 22:00 по Europe/Moscow = 19:00Z
  const lateSlot = new Date("2026-12-07T19:00:00Z");
  // Слот календаря 2026-12-07 02:00 по Europe/Moscow = 2026-12-06T23:00Z
  const earlySlot = new Date("2026-12-06T23:00:00Z");

  it("labels a slot that falls on the next day for the guest as «завтра»", () => {
    expect(slotDayShiftLabel(lateSlot, "Asia/Tokyo", "2026-12-07")).toBe("завтра");
  });

  it("labels a slot that falls on the previous day for the guest as «вчера»", () => {
    expect(slotDayShiftLabel(earlySlot, "America/New_York", "2026-12-07")).toBe("вчера");
  });

  it("returns null when the guest date matches the calendar date", () => {
    expect(slotDayShiftLabel(lateSlot, "Europe/Moscow", "2026-12-07")).toBeNull();
    expect(slotDayShiftLabel(lateSlot, "America/New_York", "2026-12-07")).toBeNull();
  });

  it("handles the extreme 26-hour spread between UTC+14 and UTC-12", () => {
    // 2026-12-07 23:00 в Etc/GMT+12 (UTC-12) = 2026-12-08T11:00Z = 2026-12-09 01:00 в Pacific/Kiritimati
    const slot = new Date("2026-12-08T11:00:00Z");
    expect(slotDayShiftLabel(slot, "Pacific/Kiritimati", "2026-12-07")).toBe("послезавтра");
  });
});

describe("supportedTimeZones", () => {
  it("lists IANA zones alphabetically without duplicates, always with UTC", () => {
    const zones = supportedTimeZones();
    expect(zones).toContain("Asia/Tokyo");
    expect(zones).toContain("Europe/Moscow");
    expect(zones).toContain("UTC");
    expect(zones).toEqual([...zones].sort());
    expect(new Set(zones).size).toBe(zones.length);
  });

  it("adds the requested zones that the runtime does not list", () => {
    expect(supportedTimeZones(["Asia/Tokyo", "Etc/Custom"])).toContain("Etc/Custom");
  });
});

describe("timeZoneOptions", () => {
  it("labels every supported zone with its UTC offset at the given moment", () => {
    // Asia/Kolkata среда может перечислять под псевдонимом — просим добавить явно
    const options = timeZoneOptions(["Asia/Kolkata"], NOW);
    expect(options.find((option) => option.value === "Asia/Tokyo")?.label).toBe(
      "Asia/Tokyo (UTC+9)",
    );
    expect(options.find((option) => option.value === "Asia/Kolkata")?.label).toBe(
      "Asia/Kolkata (UTC+5:30)",
    );
    expect(options.find((option) => option.value === "America/New_York")?.label).toBe(
      "America/New_York (UTC-5)",
    );
    expect(options.length).toBe(supportedTimeZones(["Asia/Kolkata"]).length);
  });

  it("follows the offset in force at the given moment", () => {
    const summer = Date.UTC(2027, 6, 7, 10, 0);
    expect(
      timeZoneOptions([], summer).find((option) => option.value === "America/New_York")?.label,
    ).toBe("America/New_York (UTC-4)");
  });
});

describe("filterTimeZoneOptions", () => {
  const options = timeZoneOptions(["Asia/Tokyo"], NOW);

  it("returns every option for an empty query", () => {
    expect(filterTimeZoneOptions(options, "  ")).toEqual(options);
  });

  it("finds a zone by part of its name, ignoring case and underscores", () => {
    expect(filterTimeZoneOptions(options, "tokyo").map((option) => option.value)).toEqual([
      "Asia/Tokyo",
    ]);
    expect(filterTimeZoneOptions(options, "NEW york").map((option) => option.value)).toContain(
      "America/New_York",
    );
  });

  it("finds zones by UTC offset", () => {
    const values = filterTimeZoneOptions(options, "utc+9)").map((option) => option.value);
    expect(values).toContain("Asia/Tokyo");
    expect(values).not.toContain("Europe/Moscow");
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterTimeZoneOptions(options, "atlantis")).toEqual([]);
  });
});
