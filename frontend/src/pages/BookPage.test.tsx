import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BookPage } from "./BookPage";
import { ApiError, type MeetingDto, type MeetingTypeDto } from "@/lib/api";
import { bookingWindow, dayChipParts, readBrowserTimeZone } from "@/lib/time";

// Пояс браузера задаёт каждый тест: без этого результат зависел бы от пояса машины
vi.mock("@/lib/time", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/time")>()),
  readBrowserTimeZone: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  ApiError: class MockApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly errors?: Array<{ field: string; code: string; message: string }>;

    constructor(
      status: number,
      code: string,
      message: string,
      errors?: Array<{ field: string; code: string; message: string }>,
    ) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.code = code;
      this.errors = errors;
    }
  },
  listMeetingTypes: vi.fn(),
  getAvailability: vi.fn(),
  listSlots: vi.fn(),
  createMeeting: vi.fn(),
}));

import { createMeeting, getAvailability, listMeetingTypes, listSlots } from "@/lib/api";

const mockedTypes = vi.mocked(listMeetingTypes);
const mockedAvailability = vi.mocked(getAvailability);
const mockedSlots = vi.mocked(listSlots);
const mockedCreate = vi.mocked(createMeeting);
const mockedBrowserZone = vi.mocked(readBrowserTimeZone);

// 2026-12-07T10:00Z — понедельник, 13:00 по Europe/Moscow
const FIXED_NOW = Date.UTC(2026, 11, 7, 10, 0);
const window = bookingWindow("Europe/Moscow", FIXED_NOW);
const busyDate = window[2];

const types: MeetingTypeDto[] = [
  {
    id: "0198f6a1-7a2b-7000-8000-000000000001",
    name: "Вводная встреча",
    description: "Знакомимся, обсуждаем задачу и договариваемся о следующем шаге.",
    durationMinutes: 30,
  },
  {
    id: "0198f6a1-7a2b-7000-8000-000000000002",
    name: "Разбор кода",
    description: "Совместно смотрим ваш код или архитектуру и собираем рекомендации.",
    durationMinutes: 60,
  },
];

const seededAvailability = {
  timezone: "Europe/Moscow",
  monday: [{ start: "09:00", end: "17:00" }],
  tuesday: [{ start: "09:00", end: "17:00" }],
  wednesday: [{ start: "09:00", end: "17:00" }],
  thursday: [{ start: "09:00", end: "17:00" }],
  friday: [{ start: "09:00", end: "17:00" }],
  saturday: [],
  sunday: [],
};

/** Занят день без Доступности (сб/вс) и день с вычтенными Встречами. */
function startsFor(date: string): string[] {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6 || date === busyDate) {
    return [];
  }
  return ["09:00", "10:00"];
}

/** Моменты тех же стартов: Europe/Moscow — UTC+3 круглый год. */
function startsAtFor(date: string): Date[] {
  return startsFor(date).map((start) => new Date(`${date}T${start}:00+03:00`));
}

function chip(date: string) {
  const parts = dayChipParts(date);
  return screen.getByRole("button", { name: new RegExp(`^${parts.weekday}, ${parts.day} `) });
}

describe("BookPage", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: FIXED_NOW, shouldAdvanceTime: true });
    mockedBrowserZone.mockReturnValue("Europe/Moscow");
    mockedTypes.mockResolvedValue(types);
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedSlots.mockImplementation((_typeId, date) => {
      return Promise.resolve({
        date,
        timezone: "Europe/Moscow",
        starts: startsFor(date),
        startsAt: startsAtFor(date),
      });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  it("lists meeting types with name, description and duration", async () => {
    render(<BookPage />);

    expect(await screen.findByText("Вводная встреча")).toBeTruthy();
    expect(
      screen.getByText("Знакомимся, обсуждаем задачу и договариваемся о следующем шаге."),
    ).toBeTruthy();
    expect(screen.getByText("30 мин")).toBeTruthy();
    expect(screen.getByText("Разбор кода")).toBeTruthy();
    expect(screen.getByText("60 мин")).toBeTruthy();
  });

  it("after picking a type shows the 14-day window with today labeled as a word", async () => {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));

    const chips = await screen.findAllByRole("button", {
      name: /— (Слотов нет|есть Слоты)$/,
    });
    expect(chips.length).toBe(14);
    // «Сегодня» помечена словом вместо месяца
    expect(chip(window[0]).textContent).toContain("сегодня");
    expect(chip(window[0]).getAttribute("aria-label")).toContain("сегодня");
    expect(chip(window[1]).textContent).not.toContain("сегодня");
  });

  it("dims and strikes busy days", async () => {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));

    const chips = await screen.findAllByRole("button", { name: /— Слотов нет$/ });
    expect(chips.length).toBe(5); // среда с вычтенными Встречами + два выходных на две недели
    for (const busy of chips) {
      expect(busy.className).toContain("bg-muted"); // приглушен
      expect(busy.querySelector(".line-through")).toBeTruthy(); // зачёркнут
    }
  });

  it("shows free slots of the selected day with the calendar timezone label", async () => {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));

    // Первым авто-выбирается первый день с Слотами — сегодня
    expect(await screen.findByRole("button", { name: "09:00" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "10:00" })).toBeTruthy();
    expect(screen.getByText(/Пояс календаря: Europe\/Moscow \(UTC\+3\)/)).toBeTruthy();
    // Карточка выбранного типа: длительность и пометка пояса
    expect(screen.getByText("Длительность: 60 мин")).toBeTruthy();
    expect(screen.getByText("Время — Europe/Moscow (UTC+3)")).toBeTruthy();
  });

  it("honestly shows an empty slot list when a busy day is clicked", async () => {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));
    await screen.findByRole("button", { name: "09:00" });

    fireEvent.click(chip(busyDate));

    expect(
      await screen.findByText("В этот день свободных Слотов нет — выберите другой день."),
    ).toBeTruthy();
    // Слоты предыдущего дня ушли — список честно пуст
    expect(screen.queryByRole("button", { name: "09:00" })).toBeNull();
  });
});

describe("BookPage — подтверждение Записи", () => {
  const type = types[1]; // «Разбор кода», 60 мин
  const createdMeeting: MeetingDto = {
    id: "0198f6a1-7a2b-7000-8000-0000000000ff",
    meetingType: { id: type.id, name: "Разбор кода" },
    date: window[0],
    startTime: "09:00",
    endTime: "10:00",
    guest: { name: "Аня", email: "anya@example.com" },
  };

  /** Открывает экран с выбранной формой: тип → день с Слотами → Слот. */
  async function openGuestForm() {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));
    fireEvent.click(await screen.findByRole("button", { name: "09:00" }));
    await screen.findByText("Подтвердите Запись");
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: FIXED_NOW, shouldAdvanceTime: true });
    mockedBrowserZone.mockReturnValue("Europe/Moscow");
    mockedTypes.mockResolvedValue(types);
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedSlots.mockImplementation((_typeId, date) => {
      return Promise.resolve({
        date,
        timezone: "Europe/Moscow",
        starts: startsFor(date),
        startsAt: startsAtFor(date),
      });
    });
    mockedCreate.mockResolvedValue(createdMeeting);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  it("validates guest fields inline before sending anything", async () => {
    await openGuestForm();

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    expect(await screen.findByText("Введите имя")).toBeTruthy();
    expect(screen.getByText("Введите почту")).toBeTruthy();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("keeps the submit disabled while in flight so a double click sends once", async () => {
    let resolveMeeting!: (meeting: MeetingDto) => void;
    mockedCreate.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMeeting = resolve;
        }),
    );
    await openGuestForm();
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });

    const submit = screen.getByRole("button", { name: /Подтвердить Запись/ });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedCreate).toHaveBeenCalledWith({
      meetingTypeId: type.id,
      date: window[0],
      startTime: "09:00",
      // Комментарий не введён — поле не отправляется вовсе (ADR-0003)
      guest: { name: "Аня", email: "anya@example.com" },
    });
    const disabledSubmit = await screen.findByRole("button", { name: /Подтверждаем…/ });
    expect(disabledSubmit.hasAttribute("disabled")).toBe(true);

    resolveMeeting(createdMeeting);
    expect(await screen.findByText("Запись подтверждена")).toBeTruthy();
  });

  it("shows the confirmation with type, date, time and calendar timezone", async () => {
    await openGuestForm();
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    expect(await screen.findByText("Запись подтверждена")).toBeTruthy();
    expect(screen.getByText("Разбор кода")).toBeTruthy();
    expect(screen.getByText("понедельник, 7 декабря")).toBeTruthy();
    expect(screen.getByText(/09:00–10:00 · Europe\/Moscow \(UTC\+3\)/)).toBeTruthy();
    expect(screen.getByText("Аня")).toBeTruthy();
    expect(screen.getByText("anya@example.com")).toBeTruthy();
  });

  it("on 409 keeps the input, refetches the day and returns focus to slots", async () => {
    mockedCreate.mockRejectedValueOnce(
      new ApiError(409, "slot_conflict", "Выбранное время уже занято"),
    );
    await openGuestForm();
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });
    const slotsBefore = mockedSlots.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    expect(await screen.findByText("Это время только что заняли — выберите другое.")).toBeTruthy();
    // Ввод сохранён: Слот сброшен, но Данные гостя остались
    expect(screen.queryByRole("button", { name: /Подтвердить Запись/ })).toBeNull();
    // Список Слотов дня обновлён
    expect(mockedSlots.mock.calls.length).toBeGreaterThan(slotsBefore);
    // Фокус возвращён к зоне выбора Слота
    const slotZone = screen.getByText("Выберите время").closest('[tabindex="-1"]');
    expect(slotZone).not.toBeNull();
    expect(document.activeElement).toBe(slotZone);

    // Гость выбирает другой Слот — форма возвращается с сохранённым вводом
    fireEvent.click(await screen.findByRole("button", { name: "10:00" }));
    expect((screen.getByLabelText("Имя") as HTMLInputElement).value).toBe("Аня");
    expect((screen.getByLabelText("Почта") as HTMLInputElement).value).toBe("anya@example.com");
  });

  it("on 422 shows the past-slot message near the slot area", async () => {
    mockedCreate.mockRejectedValueOnce(
      new ApiError(422, "slot_in_past", "Выбранное время уже прошло"),
    );
    await openGuestForm();
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    expect(await screen.findByText("Это время уже прошло — выберите другое.")).toBeTruthy();
  });

  it("shows server field errors inline at the fields", async () => {
    mockedCreate.mockRejectedValueOnce(
      new ApiError(400, "validation_failed", "Данные Записи заполнены с ошибками", [
        { field: "guest.name", code: "empty", message: "Введите имя" },
        { field: "guest.email", code: "invalid", message: "Похоже, в почте опечатка" },
      ]),
    );
    await openGuestForm();
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "   " } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "nope" } });

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    expect(await screen.findByText("Введите имя")).toBeTruthy();
    expect(screen.getByText("Похоже, в почте опечатка")).toBeTruthy();
  });
});

describe("BookPage — Пояс гостя", () => {
  const type = types[1];
  const createdMeeting: MeetingDto = {
    id: "0198f6a1-7a2b-7000-8000-0000000000ff",
    meetingType: { id: type.id, name: "Разбор кода" },
    date: window[0],
    startTime: "09:00",
    endTime: "10:00",
    guest: { name: "Аня", email: "anya@example.com" },
  };

  /** Слоты рабочих дней с заданными стартами Пояса календаря (Europe/Moscow, UTC+3). */
  function mockWeekdaySlots(starts: string[]): void {
    mockedSlots.mockImplementation((_typeId, date) => {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const dayStarts = weekday === 0 || weekday === 6 ? [] : starts;
      return Promise.resolve({
        date,
        timezone: "Europe/Moscow",
        starts: dayStarts,
        startsAt: dayStarts.map((start) => new Date(`${date}T${start}:00+03:00`)),
      });
    });
  }

  async function openSlots() {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));
    await screen.findByText("Выберите время");
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: FIXED_NOW, shouldAdvanceTime: true });
    mockedTypes.mockResolvedValue(types);
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedCreate.mockReset();
    mockedCreate.mockResolvedValue(createdMeeting);
    mockWeekdaySlots(["09:00", "10:00"]);
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  it("shows slots in the browser zone with a hint naming both zones", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");

    await openSlots();

    // 09:00 и 10:00 по Москве — 15:00 и 16:00 в Токио
    expect(await screen.findByRole("button", { name: "15:00" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "16:00" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "09:00" })).toBeNull();
    expect(
      screen.getByText(
        "Время показано в вашем поясе: Asia/Tokyo (UTC+9). Пояс календаря: Europe/Moscow (UTC+3).",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Время — Asia/Tokyo (UTC+9)")).toBeTruthy();
  });

  it("keeps the day strip in calendar days while marking a slot that falls on tomorrow", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    // 22:00 и 23:00 по Москве — 04:00 и 05:00 следующего дня в Токио
    mockWeekdaySlots(["22:00", "23:00"]);

    await openSlots();

    expect(await screen.findByRole("button", { name: "04:00 завтра" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "05:00 завтра" })).toBeTruthy();
    // Выбранный день и лента остаются днями Пояса календаря
    expect(chip(window[0]).getAttribute("aria-pressed")).toBe("true");
    expect(chip(window[0]).getAttribute("aria-label")).toContain("сегодня");
  });

  it("marks a slot that falls on yesterday for the guest", async () => {
    mockedBrowserZone.mockReturnValue("America/New_York");
    // 02:00 по Москве — 18:00 предыдущего дня в Нью-Йорке (UTC−5)
    mockWeekdaySlots(["02:00"]);

    await openSlots();

    expect(await screen.findByRole("button", { name: "18:00 вчера" })).toBeTruthy();
  });

  it("labels the zone with the offset in force at the shown slots, not at the current moment", async () => {
    mockedBrowserZone.mockReturnValue("America/New_York");
    // «Сейчас» — декабрь (UTC−5), но показанные слоты летние (UTC−4)
    mockedSlots.mockImplementation((_typeId, date) =>
      Promise.resolve({
        date,
        timezone: "Europe/Moscow",
        starts: ["09:00"],
        startsAt: [new Date("2027-07-07T06:00:00Z")],
      }),
    );

    await openSlots();

    expect(await screen.findByRole("button", { name: "02:00" })).toBeTruthy();
    expect(
      screen.getByText(
        "Время показано в вашем поясе: America/New_York (UTC-4). Пояс календаря: Europe/Moscow (UTC+3).",
      ),
    ).toBeTruthy();
  });

  it.each([
    { side: "winter slots (UTC-5)", startsAt: "2026-12-08T06:00:00Z", offset: "UTC-5" },
    { side: "summer slots (UTC-4)", startsAt: "2027-07-07T06:00:00Z", offset: "UTC-4" },
  ])(
    "shows the same offset in the zone list and in the hint for $side",
    async ({ startsAt, offset }) => {
      mockedBrowserZone.mockReturnValue("America/New_York");
      // «Сейчас» — 7 декабря 2026; слоты по разные стороны перехода на летнее время
      mockedSlots.mockImplementation((_typeId, date) =>
        Promise.resolve({
          date,
          timezone: "Europe/Moscow",
          starts: ["09:00"],
          startsAt: [new Date(startsAt)],
        }),
      );
      const label = `America/New_York (${offset})`;

      await openSlots();
      fireEvent.click(screen.getByRole("button", { name: "Сменить пояс" }));
      fireEvent.change(screen.getByRole("searchbox", { name: "Поиск пояса" }), {
        target: { value: "new york" },
      });

      expect(await screen.findByRole("button", { name: label })).toBeTruthy();
      expect(
        screen.getByText(
          `Время показано в вашем поясе: ${label}. Пояс календаря: Europe/Moscow (UTC+3).`,
        ),
      ).toBeTruthy();
    },
  );

  async function chooseNewYork() {
    fireEvent.click(screen.getByRole("button", { name: "Сменить пояс" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Поиск пояса" }), {
      target: { value: "new york" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "America/New_York (UTC-5)" }));
    await screen.findByRole("button", { name: "01:00" });
  }

  it("returns to the browser zone with one action", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    await openSlots();
    await chooseNewYork();

    fireEvent.click(screen.getByRole("button", { name: "Вернуться к поясу браузера" }));

    expect(await screen.findByRole("button", { name: "15:00" })).toBeTruthy();
    expect(screen.getByText("Время — Asia/Tokyo (UTC+9)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Вернуться к поясу браузера" })).toBeNull();
  });

  it("changes and resets the zone without requesting slots again", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    await openSlots();
    expect(mockedSlots).toHaveBeenCalledTimes(14);
    const initialCalls = mockedSlots.mock.calls.slice();

    await chooseNewYork();
    expect(mockedSlots.mock.calls).toEqual(initialCalls);
    fireEvent.click(screen.getByRole("button", { name: "Вернуться к поясу браузера" }));
    await screen.findByRole("button", { name: "15:00" });
    expect(mockedSlots.mock.calls).toEqual(initialCalls);
  });

  it("keeps an already selected slot when the zone changes and submits the same calendar time", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    await openSlots();
    fireEvent.click(await screen.findByRole("button", { name: "15:00" }));
    await screen.findByText("Подтвердите Запись");

    await chooseNewYork();

    expect(screen.getByRole("button", { name: "01:00" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));
    await screen.findByText("Запись подтверждена");
    expect(mockedCreate).toHaveBeenCalledExactlyOnceWith({
      meetingTypeId: type.id,
      date: window[0],
      startTime: "09:00",
      guest: { name: "Аня", email: "anya@example.com" },
    });
  });

  it("shows no extra hint or day marks when the browser zone equals the calendar zone", async () => {
    mockedBrowserZone.mockReturnValue("Europe/Moscow");
    mockWeekdaySlots(["22:00", "23:00"]);

    await openSlots();

    expect(await screen.findByRole("button", { name: "22:00" })).toBeTruthy();
    expect(
      screen.getByText(/Пояс календаря: Europe\/Moscow \(UTC\+3\) — время показано/),
    ).toBeTruthy();
    expect(screen.queryByText(/в вашем поясе/)).toBeNull();
    expect(screen.queryByText("завтра")).toBeNull();
    expect(screen.queryByText("вчера")).toBeNull();
  });

  it.each([
    ["the browser reports no zone", undefined],
    ["the browser zone is not supported", "Mars/Olympus_Mons"],
  ])("falls back to the calendar zone when %s", async (_case, browserZone) => {
    mockedBrowserZone.mockReturnValue(browserZone);

    await openSlots();

    expect(await screen.findByRole("button", { name: "09:00" })).toBeTruthy();
    expect(screen.getByText("Время — Europe/Moscow (UTC+3)")).toBeTruthy();
    expect(screen.queryByText(/в вашем поясе/)).toBeNull();
  });

  it("books a slot picked in another zone with the calendar date and time, without a guest zone", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    await openSlots();
    fireEvent.click(await screen.findByRole("button", { name: "15:00" }));
    await screen.findByText("Подтвердите Запись");
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    await screen.findByText("Запись подтверждена");
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    expect(mockedCreate).toHaveBeenCalledWith({
      meetingTypeId: type.id,
      date: window[0],
      startTime: "09:00",
      guest: { name: "Аня", email: "anya@example.com" },
    });
  });
});

describe("BookPage — подтверждение в Поясе гостя", () => {
  const type = types[1];

  /** Встреча на [start]–[end] Пояса календаря в первый день Окна записи. */
  function meetingAt(start: string, end: string): MeetingDto {
    return {
      id: "0198f6a1-7a2b-7000-8000-0000000000ff",
      meetingType: { id: type.id, name: "Разбор кода" },
      date: window[0],
      startTime: start,
      endTime: end,
      guest: { name: "Аня", email: "anya@example.com" },
    };
  }

  /** Слоты рабочих дней с заданными стартами Пояса календаря (Europe/Moscow, UTC+3). */
  function mockWeekdaySlots(starts: string[]): void {
    mockedSlots.mockImplementation((_typeId, date) => {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const dayStarts = weekday === 0 || weekday === 6 ? [] : starts;
      return Promise.resolve({
        date,
        timezone: "Europe/Moscow",
        starts: dayStarts,
        startsAt: dayStarts.map((start) => new Date(`${date}T${start}:00+03:00`)),
      });
    });
  }

  /** Тип → первый слот [slotName] → Данные гостя → «Подтвердить Запись». */
  async function book(slotName: string) {
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));
    fireEvent.click(await screen.findByRole("button", { name: slotName }));
    await screen.findByText("Подтвердите Запись");
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));
    await screen.findByText("Запись подтверждена");
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: FIXED_NOW, shouldAdvanceTime: true });
    mockedBrowserZone.mockReturnValue("Europe/Moscow");
    mockedTypes.mockResolvedValue(types);
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockWeekdaySlots(["09:00", "10:00"]);
    mockedCreate.mockReset();
    mockedCreate.mockResolvedValue(meetingAt("09:00", "10:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  it("shows the meeting in the guest zone and also in the calendar zone when they differ", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");

    await book("15:00");

    expect(screen.getByText("понедельник, 7 декабря")).toBeTruthy();
    expect(screen.getByText("15:00–16:00 · Asia/Tokyo (UTC+9)")).toBeTruthy();
    expect(screen.getByText("В Поясе календаря")).toBeTruthy();
    expect(
      screen.getByText("понедельник, 7 декабря, 09:00–10:00 · Europe/Moscow (UTC+3)"),
    ).toBeTruthy();
  });

  it("moves the date to the guest day when the meeting crosses midnight for the guest", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    mockWeekdaySlots(["22:00"]);
    mockedCreate.mockResolvedValue(meetingAt("22:00", "23:00"));

    await book("04:00 завтра");

    expect(screen.getByText("вторник, 8 декабря")).toBeTruthy();
    expect(screen.getByText("04:00–05:00 · Asia/Tokyo (UTC+9)")).toBeTruthy();
    expect(
      screen.getByText("понедельник, 7 декабря, 22:00–23:00 · Europe/Moscow (UTC+3)"),
    ).toBeTruthy();
  });

  it("shows the zone chosen in the selector instead of the browser zone", async () => {
    mockedBrowserZone.mockReturnValue("Asia/Tokyo");
    render(<BookPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Разбор кода/ }));
    await screen.findByRole("button", { name: "15:00" });
    fireEvent.click(screen.getByRole("button", { name: "Сменить пояс" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Поиск пояса" }), {
      target: { value: "new york" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "America/New_York (UTC-5)" }));
    fireEvent.click(await screen.findByRole("button", { name: "01:00" }));
    await screen.findByText("Подтвердите Запись");
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "Аня" } });
    fireEvent.change(screen.getByLabelText("Почта"), { target: { value: "anya@example.com" } });

    fireEvent.click(screen.getByRole("button", { name: /Подтвердить Запись/ }));

    await screen.findByText("Запись подтверждена");
    expect(screen.getByText("01:00–02:00 · America/New_York (UTC-5)")).toBeTruthy();
    expect(
      screen.getByText("понедельник, 7 декабря, 09:00–10:00 · Europe/Moscow (UTC+3)"),
    ).toBeTruthy();
  });

  it("shows the meeting once when the guest zone equals the calendar zone", async () => {
    await book("09:00");

    expect(screen.getByText("09:00–10:00 · Europe/Moscow (UTC+3)")).toBeTruthy();
    expect(screen.queryByText("В Поясе календаря")).toBeNull();
  });
});
