// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchStorytellerGame, updateStorytellerGame } from "@/lib/api";
import { AppError } from "@/lib/app-error";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { createSeat } from "@/lib/game-state/mutations";
import { createStorytellerSync } from "@/lib/storyteller-sync";

vi.mock("@/lib/api", () => ({
  fetchStorytellerGame: vi.fn(),
  updateStorytellerGame: vi.fn(),
}));
const read = vi.mocked(fetchStorytellerGame);
const write = vi.mocked(updateStorytellerGame);

function game(): StorytellerSnapshot {
  return {
    game: {
      joinCode: "ABC234",
      edition: "tb",
      phase: "setup",
      dayNumber: 1,
      version: 1,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
    events: [],
    seats: [createSeat(0)],
    gameTokens: [],
  };
}

function start(initial = game()) {
  const sync = createStorytellerSync(initial.game.joinCode, initial);
  const stop = sync.start();
  return { ...sync, stop, initial };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  localStorage.clear();
});

describe("storyteller sync", () => {
  it("backs off repeated denials, but allows a manual retry", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
    const blocked = new AppError("access_blocked", "Blocked", {
      retryAfterSeconds: 90,
    });
    read
      .mockRejectedValueOnce(blocked)
      .mockResolvedValue({ snapshot: sync.initial });
    await sync.refresh();
    clock.mockReturnValue(90_999);
    await sync.requestRefresh();
    expect(read).toHaveBeenCalledOnce();
    clock.mockReturnValue(91_000);
    await sync.requestRefresh();
    expect(read).toHaveBeenCalledTimes(2);
    read.mockRejectedValueOnce(blocked);
    await sync.refresh();
    await sync.refresh();
    expect(read).toHaveBeenCalledTimes(4);
    expect(sync.getState().refreshError).toBeNull();
  });

  it("waits for an authorized read before replaying a blocked write", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    const blocked = new AppError("access_blocked", "Blocked");
    write.mockRejectedValueOnce(blocked);
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().refreshError).toBe(blocked));
    sync.commit({ phase: "day" });
    await sync.requestRefresh();
    expect(read).not.toHaveBeenCalled();
    read.mockRejectedValueOnce(blocked);
    await sync.refresh();
    expect(write).toHaveBeenCalledOnce();
    expect(sync.getState().pendingCount).toBe(2);
    read.mockResolvedValueOnce({ snapshot: sync.initial });
    const night = game();
    night.game.phase = "night";
    night.game.version = 2;
    const day = game();
    day.game.phase = "day";
    day.game.version = 3;
    write
      .mockResolvedValueOnce({ snapshot: night })
      .mockResolvedValueOnce({ snapshot: day });
    await sync.refresh();
    expect(write.mock.calls.slice(1)).toEqual([
      ["ABC234", { phase: "night", expectedVersion: 1 }],
      ["ABC234", { phase: "day", expectedVersion: 2 }],
    ]);
    expect(sync.getState().snapshot).toEqual(day);
    expect(sync.getState().pendingCount).toBe(0);
  });

  it("recognizes an edit already saved when its response was lost", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    write.mockRejectedValueOnce(new AppError("network", "Offline"));
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("error"));
    const saved = game();
    saved.game.phase = "night";
    saved.game.version = 2;
    read.mockResolvedValueOnce({ snapshot: saved });
    await sync.refresh();
    expect(sync.getState()).toMatchObject({
      pendingCount: 0,
      snapshot: saved,
      justSynced: true,
    });
    expect(write).toHaveBeenCalledOnce();
  });

  it("rebases a conflict once and keeps the name of a player who joined", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    const seat = sync.initial.seats[0]!;
    const joined = game();
    joined.game.version = 2;
    joined.seats = [{ ...seat, claimedByPlayer: true, playerName: "Maya" }];
    const seats = [{ ...joined.seats[0]!, alive: false }];
    const saved = { ...joined, game: { ...joined.game, version: 3 }, seats };
    write
      .mockRejectedValueOnce(new AppError("conflict", "Joined"))
      .mockResolvedValueOnce({ snapshot: saved });
    read.mockResolvedValueOnce({ snapshot: joined });
    sync.commit({ seats: [{ ...seat, alive: false }] });
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    expect(write).toHaveBeenLastCalledWith("ABC234", {
      expectedVersion: 2,
      seats,
    });
    expect(sync.getState().snapshot).toEqual(saved);
  });

  it("does not discard an edit after a rejected read", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    window.dispatchEvent(new Event("offline"));
    sync.commit({ phase: "night" });
    read.mockRejectedValueOnce(new AppError("invalid_input", "Read failed"));
    await sync.refresh();
    sync.discardRejectedEdit();
    expect(sync.getState()).toMatchObject({
      canDiscard: false,
      pendingCount: 1,
    });
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(1);
  });

  it("only discards the rejected write on request, then syncs later edits", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    write.mockRejectedValueOnce(new AppError("invalid_input", "Rejected"));
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().canDiscard).toBe(true));
    sync.commit({ phase: "day" });
    await sync.requestRefresh();
    expect(read).not.toHaveBeenCalled();
    expect(sync.getState().pendingCount).toBe(2);
    const day = game();
    day.game.phase = "day";
    read.mockResolvedValueOnce({ snapshot: sync.initial });
    write.mockResolvedValueOnce({ snapshot: day });
    sync.discardRejectedEdit();
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    expect(sync.getState()).toMatchObject({ snapshot: day, canDiscard: false });
  });

  it("stops after an authorization failure", async ({ onTestFinished }) => {
    const sync = start();
    onTestFinished(sync.stop);
    const denied = new AppError("unauthorized", "Invalid credential");
    write.mockRejectedValueOnce(denied);
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().refreshError).toBe(denied));
    sync.commit({ phase: "day" });
    await sync.refresh();
    expect(sync.getState().pendingCount).toBe(1);
    expect(read).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();
  });

  it("never sends offline edits into another game using the same code", async ({
    onTestFinished,
  }) => {
    const sync = start();
    onTestFinished(sync.stop);
    window.dispatchEvent(new Event("offline"));
    sync.commit({ phase: "night" });
    const replacement = game();
    replacement.game.createdAt = "2026-04-20T00:00:00Z";
    read.mockResolvedValueOnce({ snapshot: replacement });
    await sync.refresh();
    expect(sync.getState().refreshError?.code).toBe("not_found");
    expect(sync.getState().pendingCount).toBe(1);
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the newer grimoire if a read returns an older version", async ({
    onTestFinished,
  }) => {
    const initial = game();
    initial.game.version = 3;
    const sync = start(initial);
    onTestFinished(sync.stop);
    read.mockResolvedValueOnce({ snapshot: game() });
    await sync.refresh();
    expect(sync.getState().snapshot.game.version).toBe(3);
    expect(sync.getState().refreshError?.code).toBe("conflict");
  });
});
