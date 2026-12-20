import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";

import { RootRoutes } from "./routes";

// /owner/meetings — реальный экран Предстоящих встреч (с #29), не заглушка:
// данные для списка и метки Пояса приходят из api-шва. Фабрика покрывает
// весь шов: на /book монтируется BookPage с его операциями.
vi.mock("@/lib/api", () => ({
  ApiError: class MockApiError extends Error {},
  listMeetingTypes: vi.fn().mockResolvedValue([]),
  createMeetingType: vi.fn(),
  getAvailability: vi.fn().mockResolvedValue({ timezone: "Europe/Moscow" }),
  putAvailability: vi.fn(),
  listSlots: vi
    .fn()
    .mockResolvedValue({ date: "", timezone: "Europe/Moscow", starts: [], startsAt: [] }),
  createMeeting: vi.fn(),
  listMeetings: vi.fn().mockResolvedValue([]),
}));

const navLabels = ["Главная", "Записаться", "Типы встреч", "Доступность", "Предстоящие встречи"];

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <RootRoutes />
    </MemoryRouter>,
  );
}

describe("RootRoutes", () => {
  afterEach(() => cleanup());

  it("renders the upcoming meetings screen at /owner/meetings", async () => {
    renderAt("/owner/meetings");
    expect(screen.getByRole("heading", { name: "Предстоящие встречи" })).toBeTruthy();
    expect(await screen.findByText(/Предстоящих Встреч нет/)).toBeTruthy();
  });

  it("renders 404 page for unknown paths", () => {
    renderAt("/unknown-page");
    expect(screen.getByRole("heading", { name: /страница не найдена/i })).toBeTruthy();
  });

  it("renders site navigation on every page", () => {
    renderAt("/book");
    const nav = screen.getByRole("navigation", { name: /основная навигация/i });
    for (const label of navLabels) {
      expect(within(nav).getByRole("link", { name: label })).toBeTruthy();
    }
  });
});
