import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MeetingTypesPage } from "./MeetingTypesPage";
import type { MeetingTypeDto } from "@/lib/api";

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
  createMeetingType: vi.fn(),
  listMeetingTypes: vi.fn(),
}));

import { createMeetingType, listMeetingTypes, ApiError } from "@/lib/api";

const mockedList = vi.mocked(listMeetingTypes);
const mockedCreate = vi.mocked(createMeetingType);

const types: MeetingTypeDto[] = [
  {
    id: "0198c0a0-0000-7000-8000-000000000001",
    name: "Аудит",
    description: "Разбираем проект",
    durationMinutes: 30,
  },
  {
    id: "0198c0a0-0000-7000-8000-000000000002",
    name: "Код-ревью",
    description: "Смотрим код вместе",
    durationMinutes: 60,
  },
];

describe("MeetingTypesPage", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders meeting types from the api without ids on screen", async () => {
    mockedList.mockResolvedValue(types);
    render(<MeetingTypesPage />);

    expect(await screen.findByText("Аудит")).toBeTruthy();
    expect(screen.getByText("Код-ревью")).toBeTruthy();
    expect(screen.getByText(/разбираем проект/i)).toBeTruthy();
    expect(screen.getByText("30 мин")).toBeTruthy();
    expect(screen.getByText("60 мин")).toBeTruthy();
    // id — серверный, на экране его нет
    expect(screen.queryByText(/0198c0a0/)).toBeNull();
  });

  it("shows empty state when there are no meeting types", async () => {
    mockedList.mockResolvedValue([]);
    render(<MeetingTypesPage />);

    expect(await screen.findByText(/пока нет/i)).toBeTruthy();
  });

  it("loads the list on mount", async () => {
    mockedList.mockResolvedValue([]);
    render(<MeetingTypesPage />);

    await screen.findByText(/пока нет/i);
    expect(mockedList).toHaveBeenCalledTimes(1);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("validates the form inline before sending anything", async () => {
    mockedList.mockResolvedValue([]);
    render(<MeetingTypesPage />);
    await screen.findByText(/пока нет/i);

    fireEvent.click(screen.getByRole("button", { name: /создать тип встречи/i }));

    expect(await screen.findByText("Введите название")).toBeTruthy();
    expect(screen.getByText("Введите описание")).toBeTruthy();
    expect(screen.getByText(/целое число от 5 до 1440/i)).toBeTruthy();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("creates a meeting type, refreshes the list and clears the form", async () => {
    const created: MeetingTypeDto = {
      id: "0198c0a0-0000-7000-8000-000000000003",
      name: "Воркшоп",
      description: "Практика",
      durationMinutes: 90,
    };
    mockedList.mockResolvedValueOnce([]).mockResolvedValueOnce([created, ...types]);
    mockedCreate.mockResolvedValue(created);
    render(<MeetingTypesPage />);
    await screen.findByText(/пока нет/i);

    fireEvent.change(screen.getByLabelText(/название/i), { target: { value: "  Воркшоп  " } });
    fireEvent.change(screen.getByLabelText(/описание/i), { target: { value: "Практика" } });
    fireEvent.change(screen.getByLabelText(/длительность/i), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: /создать тип встречи/i }));

    await screen.findByText("Аудит");
    expect(mockedCreate).toHaveBeenCalledTimes(1);
    // клиент отправляет ввод как есть — trim делает сервер
    expect(mockedCreate).toHaveBeenCalledWith({
      name: "  Воркшоп  ",
      description: "Практика",
      durationMinutes: 90,
    });
    const nameInput = screen.getByLabelText(/название/i) as HTMLInputElement;
    expect(nameInput.value).toBe("");
    // список перечитан: была фаза «пока нет», появились новые типы
    expect(screen.getByText("Воркшоп")).toBeTruthy();
    expect(screen.queryByText(/пока нет/i)).toBeNull();
  });

  it("shows server field errors inline and keeps the input", async () => {
    mockedList.mockResolvedValue([]);
    mockedCreate.mockRejectedValue(
      new ApiError(400, "validation_failed", "Данные Типа встречи заполнены с ошибками", [
        { field: "name", code: "empty", message: "Введите название" },
      ]),
    );
    render(<MeetingTypesPage />);
    await screen.findByText(/пока нет/i);

    fireEvent.change(screen.getByLabelText(/описание/i), { target: { value: "Практика" } });
    fireEvent.change(screen.getByLabelText(/длительность/i), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: /создать тип встречи/i }));

    expect(await screen.findByText("Введите название")).toBeTruthy();
    expect((screen.getByLabelText(/описание/i) as HTMLInputElement).value).toBe("Практика");
  });
});
