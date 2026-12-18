import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";

import { HomePage } from "./HomePage";

describe("HomePage", () => {
  afterEach(() => cleanup());

  it("renders hero with booking call to action", () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: /календарь звонков/i })).toBeTruthy();
    const cta = screen.getByRole("link", { name: /записаться на встречу/i });
    expect(cta.getAttribute("href")).toBe("/book");
  });

  it("renders three guest booking steps", () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /как проходит запись/i })).toBeTruthy();
    const steps = screen.getByRole("list", { name: /шаги записи/i });
    expect(steps.querySelectorAll("li")).toHaveLength(3);
  });

  it("links to owner pages", () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: /владельцу календаря/i })).toBeTruthy();
    const ownerLinks: Array<[RegExp, string]> = [
      [/типы встреч/i, "/owner/meeting-types"],
      [/доступность/i, "/owner/availability"],
      [/предстоящие встречи/i, "/owner/meetings"],
    ];
    for (const [name, href] of ownerLinks) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(href);
    }
  });
});
