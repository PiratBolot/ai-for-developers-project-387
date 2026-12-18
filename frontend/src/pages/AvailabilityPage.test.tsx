import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AvailabilityPage } from "./AvailabilityPage";
import type { AvailabilityDto, MeetingDto } from "@/lib/api";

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
      this.status = status;
      this.code = code;
      this.errors = errors;
    }
  },
  getAvailability: vi.fn(),
  listMeetings: vi.fn(),
  putAvailability: vi.fn(),
}));

import { ApiError, getAvailability, listMeetings, putAvailability } from "@/lib/api";

const mockedGet = vi.mocked(getAvailability);
const mockedPut = vi.mocked(putAvailability);
const mockedMeetings = vi.mocked(listMeetings);

// Seed контракта: Пн–Пт 09:00–17:00, сб и вс пустые, Europe/Moscow (ADR-0002)
const seeded: AvailabilityDto = {
  timezone: "Europe/Moscow",
  monday: [{ start: "09:00", end: "17:00" }],
  tuesday: [{ start: "09:00", end: "17:00" }],
  wednesday: [{ start: "09:00", end: "17:00" }],
  thursday: [{ start: "09:00", end: "17:00" }],
  friday: [{ start: "09:00", end: "17:00" }],
  saturday: [],
  sunday: [],
};

describe("AvailabilityPage", () => {
  beforeEach(() => {
    // Предупреждениям нужен источник данных — список Встреч (появился в #29);
    // по умолчанию Встреч нет, тесты предупреждений переопределяют.
    mockedMeetings.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders the pre-filled week Mon-Fri 09-17 with unavailable weekend", async () => {
    mockedGet.mockResolvedValue(seeded);
    render(<AvailabilityPage />);

    expect((await screen.findAllByDisplayValue("09:00")).length).toBe(5);
    expect(screen.getAllByDisplayValue("17:00").length).toBe(5);
    // Все семь дней на экране
    for (const label of ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    // Сб и вс — без интервалов
    expect(screen.getAllByText("День недоступен для записи.").length).toBe(2);
    // Пояс календаря предзаполнен
    const zone = screen.getByLabelText(/пояс календаря/i) as HTMLInputElement;
    expect(zone.value).toBe("Europe/Moscow");
  });

  it("sends the whole week on save and reports success", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedPut.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    fireEvent.change(screen.getByLabelText("Пн, интервал 1, начало"), {
      target: { value: "08:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    await screen.findByText(/доступность сохранена/i);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(mockedPut).toHaveBeenCalledWith({
      ...seeded,
      monday: [{ start: "08:00", end: "17:00" }],
    });
  });

  it("saves the changed calendar timezone with the week", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedPut.mockResolvedValue({ ...seeded, timezone: "Asia/Vladivostok" });
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    // История 10: любой IANA-пояс — не только быстрые варианты списка
    fireEvent.change(screen.getByLabelText(/пояс календаря/i), {
      target: { value: "Asia/Vladivostok" },
    });
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    await screen.findByText(/доступность сохранена/i);
    expect(mockedPut).toHaveBeenCalledWith({ ...seeded, timezone: "Asia/Vladivostok" });
  });

  it("shows overlapping intervals inline and does not call the api", async () => {
    mockedGet.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    // Второй интервал понедельника пересекается с первым 09:00–17:00
    fireEvent.click(screen.getByRole("button", { name: /добавить интервал \(пн\)/i }));
    fireEvent.change(screen.getByLabelText("Пн, интервал 2, начало"), {
      target: { value: "10:00" },
    });
    fireEvent.change(screen.getByLabelText("Пн, интервал 2, конец"), {
      target: { value: "11:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    expect(await screen.findByText("Интервал пересекается с другим")).toBeTruthy();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("shows invalid bounds inline and does not call the api", async () => {
    mockedGet.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    // «24:00» недопустима как начало интервала
    fireEvent.change(screen.getByLabelText("Пн, интервал 1, начало"), {
      target: { value: "24:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    expect(await screen.findByText(/началом быть не может/i)).toBeTruthy();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("shows server field errors inline and keeps the input", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedPut.mockRejectedValue(
      new ApiError(400, "validation_failed", "Доступность заполнена с ошибками", [
        {
          field: "monday[0].start",
          code: "invalid",
          message: "Начало — время «HH:MM»; «24:00» началом быть не может",
        },
      ]),
    );
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    // Черновик валиден для клиента — сервер отвечает ошибкой поля
    fireEvent.change(screen.getByLabelText("Пн, интервал 1, начало"), {
      target: { value: "08:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    expect(await screen.findByText(/началом быть не может/i)).toBeTruthy();
    expect((screen.getByLabelText("Пн, интервал 1, начало") as HTMLInputElement).value).toBe(
      "08:00",
    );
  });

  it("adds an interval to an unavailable day", async () => {
    mockedGet.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");
    expect(screen.getAllByText("День недоступен для записи.").length).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: /добавить интервал \(сб\)/i }));

    expect(screen.getAllByText("День недоступен для записи.").length).toBe(1);
    expect(screen.getByLabelText("Сб, интервал 1, начало")).toBeTruthy();
    expect(screen.getByLabelText("Сб, интервал 1, конец")).toBeTruthy();
  });

  it("removes an interval and makes the day unavailable", async () => {
    mockedGet.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    fireEvent.click(screen.getByRole("button", { name: /удалить интервал 1 \(пн\)/i }));

    expect(screen.getAllByText("День недоступен для записи.").length).toBe(3);
    expect(screen.queryByLabelText("Пн, интервал 1, начало")).toBeNull();
  });

  /** Встреча фикстуры: 2026-12-07 — понедельник, 2026-12-13 — воскресенье. */
  const meetingOn = (date: string, start: string, end: string, typeName: string): MeetingDto => ({
    id: `0198f6a1-7a2b-7000-8000-${date}-${start}`,
    meetingType: { id: `0198f6a1-7a2b-7000-8000-type-${typeName}`, name: typeName },
    date,
    startTime: start,
    endTime: end,
    guest: { name: "Аня", email: "anya@example.com" },
  });

  it("counts the meetings left outside the edited week, recomputed on every edit", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedMeetings.mockResolvedValue([
      // Понедельничная Встреча накрыта seed'ом 09:00–17:00, воскресная — нет
      meetingOn("2026-12-07", "10:00", "11:00", "Разбор кода"),
      meetingOn("2026-12-13", "11:00", "12:00", "Вводная встреча"),
    ]);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");

    // Воскресная Встреча вне новой недели сразу — предупреждение живое
    expect(await screen.findByText(/останется 1 Встреча/)).toBeTruthy();

    // Сократили понедельник — выпала и понедельничная Встреча
    fireEvent.change(screen.getByLabelText("Пн, интервал 1, начало"), {
      target: { value: "12:00" },
    });
    expect(screen.getByText(/останется 2 Встречи/)).toBeTruthy();

    // Вернули накрытие — счётчик снова 1
    fireEvent.change(screen.getByLabelText("Пн, интервал 1, начало"), {
      target: { value: "09:00" },
    });
    expect(screen.getByText(/останется 1 Встреча/)).toBeTruthy();
  });

  it("saves the week despite meetings outside it — PUT is not rejected", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedPut.mockResolvedValue(seeded);
    mockedMeetings.mockResolvedValue([
      meetingOn("2026-12-13", "11:00", "12:00", "Вводная встреча"),
    ]);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");
    expect(await screen.findByText(/останется 1 Встреча/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));

    await screen.findByText(/доступность сохранена/i);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    // Предупреждение живёт: черновик по-прежнему не накрывает Встречу (ADR-0007)
    expect(screen.getByText(/останется 1 Встреча/)).toBeTruthy();
  });

  it("warns about the timezone change consequences until the change is saved", async () => {
    mockedGet.mockResolvedValue(seeded);
    mockedPut.mockResolvedValue(seeded);
    render(<AvailabilityPage />);
    await screen.findAllByDisplayValue("09:00");
    expect(screen.queryByText(/существующие Встречи не пересчитываются/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/пояс календаря/i), {
      target: { value: "Europe/London" },
    });
    expect(await screen.findByText(/существующие Встречи не пересчитываются/i)).toBeTruthy();

    // Сохранили — изменение больше не «на весу», предупреждение снялось
    fireEvent.click(screen.getByRole("button", { name: /сохранить доступность/i }));
    await screen.findByText(/доступность сохранена/i);
    expect(screen.queryByText(/существующие Встречи не пересчитываются/i)).toBeNull();
  });
});
