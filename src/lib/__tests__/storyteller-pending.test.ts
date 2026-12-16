// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { pendingEdits } from "@/lib/storyteller-pending";

const game = { joinCode: "ABC234", createdAt: "2026-01-01T00:00:00Z" };

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("pending storyteller edits", () => {
  it("keeps the order across reloads, even with identical clock readings", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const first = pendingEdits(game);
    const a = first.append({ phase: "day" });
    const b = first.append({ phase: "night" });
    const reopened = pendingEdits(game);
    expect(reopened.restore()).toEqual([a, b]);
    const c = reopened.append({ dayNumber: 2 });
    reopened.remove(a);
    expect(pendingEdits(game).restore()).toEqual([b, c]);
  });

  it("isolates reused join codes and skips expired and malformed entries", () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now - 8 * 86_400_000);
    const expired = pendingEdits(game).append({ phase: "night" });
    clock.mockReturnValue(now);
    const other = pendingEdits({
      ...game,
      createdAt: "2026-05-02T12:00:00Z",
    }).append({ phase: "day" });
    const journal = pendingEdits(game);
    const damaged = journal.append({ phase: "day" });
    localStorage.setItem(damaged.key, "bad data");
    const valid = journal.append({ dayNumber: 2 });
    expect(journal.restore()).toEqual([valid]);
    expect(localStorage.getItem(damaged.key)).toBeNull();
    expect(localStorage.getItem(expired.key)).toBeNull();
    expect(localStorage.getItem(other.key)).not.toBeNull();
  });

  it("returns an in-memory entry if the device refuses the write", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const journal = pendingEdits(game);
    const entry = journal.append({ phase: "day" });
    expect(entry).toMatchObject({ edit: { phase: "day" }, persisted: false });
    expect(journal.acknowledged(entry)).toBe(false);
  });
});
