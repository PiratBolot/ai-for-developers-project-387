import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MeetingsPage } from "./MeetingsPage";
import type { AvailabilityDto, MeetingDto } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  getAvailability: vi.fn(),
  listMeetings: vi.fn(),
}));

import { getAvailability, listMeetings } from "@/lib/api";

const mockedAvailability = vi.mocked(getAvailability);
const mockedMeetings = vi.mocked(listMeetings);

// Seed контракта: Пн–Пт 09:00–17:00, сб и вс пустые, Europe/Moscow (ADR-0002)
const seededAvailability: AvailabilityDto = {
  timezone: "Europe/Moscow",
  monday: [{ start: "09:00", end: "17:00" }],
  tuesday: [{ start: "09:00", end: "17:00" }],
  wednesday: [{ start: "09:00", end: "17:00" }],
  thursday: [{ start: "09:00", end: "17:00" }],
  friday: [{ start: "09:00", end: "17:00" }],
  saturday: [],
  sunday: [],
};

const meetings: MeetingDto[] = [
  {
    id: "0198f6a1-7a2b-7000-8000-0000000000a1",
    meetingType: { id: "0198f6a1-7a2b-7000-8000-000000000060", name: "Разбор кода" },
    date: "2026-12-08",
    startTime: "10:00",
    endTime: "11:00",
    guest: {
      name: "Мария Ковалёва",
      email: "maria@example.com",
      comment: "Подготовлю вопросы заранее",
    },
  },
  {
    id: "0198f6a1-7a2b-7000-8000-0000000000a2",
    meetingType: { id: "0198f6a1-7a2b-7000-8000-000000000030", name: "Вводная встреча" },
    date: "2026-12-09",
    startTime: "15:30",
    endTime: "16:00",
    guest: { name: "Игорь Степанов", email: "igor@example.com" },
  },
];

describe("MeetingsPage", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders future meetings of all types with guest details and comment", async () => {
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedMeetings.mockResolvedValue(meetings);
    render(<MeetingsPage />);

    expect(await screen.findByText("Разбор кода")).toBeTruthy();
    expect(screen.getByText(/вторник, 8 декабря · 10:00–11:00/)).toBeTruthy();
    expect(screen.getByText("Мария Ковалёва")).toBeTruthy();
    expect(screen.getByText("maria@example.com")).toBeTruthy();
    // Комментарий гостя показывается (ADR-0003)
    expect(screen.getByText(/Подготовлю вопросы заранее/)).toBeTruthy();
    // Вторая Встреча — другого Типа, без Комментария
    expect(screen.getByText("Вводная встреча")).toBeTruthy();
    expect(screen.getByText(/среда, 9 декабря · 15:30–16:00/)).toBeTruthy();
    expect(screen.getByText("Игорь Степанов")).toBeTruthy();
  });

  it("labels the recorded time with the current calendar timezone", async () => {
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedMeetings.mockResolvedValue(meetings);
    render(<MeetingsPage />);

    // Время «как записано» с меткой Пояса календаря (ADR-0007)
    expect(await screen.findByText(/Europe\/Moscow \(UTC\+3\)/)).toBeTruthy();
  });

  it("shows the empty state when there are no upcoming meetings", async () => {
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedMeetings.mockResolvedValue([]);
    render(<MeetingsPage />);

    expect(await screen.findByText(/Предстоящих Встреч нет/)).toBeTruthy();
    expect(screen.queryByText("Разбор кода")).toBeNull();
  });

  it("reports a load failure instead of an empty list", async () => {
    mockedAvailability.mockResolvedValue(seededAvailability);
    mockedMeetings.mockRejectedValue(new Error("network down"));
    render(<MeetingsPage />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/Предстоящих Встреч нет/)).toBeNull();
  });
});
