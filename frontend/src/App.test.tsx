import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import App from "./App";

describe("App", () => {
  afterEach(() => cleanup());

  it("renders title", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /календарь звонков/i })).toBeTruthy();
  });
});
