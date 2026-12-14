import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ExplorePanel } from "./Explore";
import type { Explore } from "./useExplore";

const clock = vi.hoisted(() => ({ stepping: [] as boolean[], wait: 0 }));

vi.mock("../motion/parts", () => ({
  stepping: () => clock.stepping.shift() ?? false,
  settledIn: () => clock.wait,
}));

const IDLE: Explore = {
  exploring: false,
  stop: null,
  came: null,
  enter: () => undefined,
  go: () => undefined,
  leave: () => undefined,
};

afterEach(() => {
  clock.stepping = [];
  clock.wait = 0;
});

describe("the zoom out control after a step", () => {
  it("comes back when the step settled between the render and its effect", () => {
    clock.stepping = [true];
    clock.wait = 0;
    render(<ExplorePanel explore={IDLE} offered signedIn={false} />);
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeVisible();
  });

  it("stays away while the step still runs, then comes back when it settles", () => {
    vi.useFakeTimers();
    try {
      clock.stepping = [true, true];
      clock.wait = 300;
      render(<ExplorePanel explore={IDLE} offered signedIn={false} />);
      expect(screen.queryByRole("button", { name: "Zoom out" })).toBeNull();
      clock.wait = 0;
      act(() => vi.advanceTimersByTime(300));
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeVisible();
  });
});
