import { describe, expect, it } from "vitest";

import {
  createDefaultNightOrderState,
  normalizeNightOrderState,
  setNightOrderStepComplete,
  settleNightReminders,
} from "@/lib/night-order-state";

describe("night order state", () => {
  it("restores the small-game evil info override only for an explicit true value", () => {
    expect(
      normalizeNightOrderState({ smallGameEvilInfo: true }).smallGameEvilInfo,
    ).toBe(true);
    expect(
      normalizeNightOrderState({ smallGameEvilInfo: "true" }).smallGameEvilInfo,
    ).toBeFalsy();
    expect(normalizeNightOrderState({}).smallGameEvilInfo).toBeFalsy();
  });
  it("creates the default night-order controls", () => {
    expect(createDefaultNightOrderState()).toEqual({
      night: "first",
      scope: "alive",
      completed: {},
    });
  });

  it("completes the originating step once and still allows manual undo", () => {
    const step = {
      viewKey: "2:other:alive",
      entryKey: "poisoner-seat-b",
    } as const;
    const state = normalizeNightOrderState({
      trackedNight: 3,
      night: "other",
      scope: "all",
      completed: { "2:other:alive": ["dusk"], "3:other:all": ["imp"] },
    });

    const done = setNightOrderStepComplete(state, step, true);
    expect(done.completed).toEqual({
      "2:other:alive": ["dusk", "poisoner-seat-b"],
      "3:other:all": ["imp"],
    });
    expect(setNightOrderStepComplete(done, step, true)).toBe(done);
    expect(setNightOrderStepComplete(done, step, false)).toEqual(state);
  });

  it("rechecks only pending placements after a reload and respects manual changes", () => {
    const step = { viewKey: "setup:first:all", entryKey: "poisoner" } as const;
    const target = { seatId: "seat-b", reminderKey: "role:poisoner:poisoned" };
    const initial = createDefaultNightOrderState();
    const placed = setNightOrderStepComplete(initial, step, true, target);
    const restored = normalizeNightOrderState(
      JSON.parse(JSON.stringify(placed)),
    );
    expect(restored.completed[step.viewKey]).toEqual(["poisoner"]);
    expect(settleNightReminders(restored, []).completed[step.viewKey]).toEqual(
      [],
    );

    const undone = setNightOrderStepComplete(restored, step, false);
    const manual = setNightOrderStepComplete(undone, step, true);
    expect(settleNightReminders(manual, [])).toBe(manual);
    expect(setNightOrderStepComplete(manual, step, true, target)).toBe(manual);
  });

  it("normalizes persisted filters and completed entries", () => {
    expect(
      normalizeNightOrderState({
        night: "other",
        scope: "all",
        completed: {
          "other:all": ["poisoner", "poisoner", "imp"],
          invalid: ["ignored"],
        },
      }),
    ).toEqual({
      night: "other",
      scope: "all",
      completed: { "setup:other:all": ["poisoner", "imp"] },
    });
  });
  it("keeps migrated checkmarks on their original numbered night", () => {
    expect(
      normalizeNightOrderState({
        trackedNight: 2,
        completed: { "other:alive": ["imp"], "1:first:alive": ["dusk"] },
      }).completed,
    ).toEqual({ "2:other:alive": ["imp"], "1:first:alive": ["dusk"] });
  });
});
