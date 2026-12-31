// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { fetchStorytellerGame, updateStorytellerGame } from "@/lib/api";
import { AppError } from "@/lib/app-error";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import {
  appendPlayer,
  createSeat,
  patchSeat,
} from "@/lib/game-state/mutations";
import { pendingEdits } from "@/lib/storyteller-pending";
import { createStorytellerSync } from "@/lib/storyteller-sync";

vi.mock("@/lib/api", () => ({
  fetchStorytellerGame: vi.fn(),
  updateStorytellerGame: vi.fn(),
}));
const read = vi.mocked(fetchStorytellerGame);
const write = vi.mocked(updateStorytellerGame);

function game(seatCount = 1): StorytellerSnapshot {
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
    seats: Array.from({ length: seatCount }, (_, i) => createSeat(i)),
    gameTokens: [],
  };
}

function start(initial = game()) {
  const sync = createStorytellerSync(initial);
  const stop = sync.start();
  onTestFinished(stop);
  return { ...sync, stop, initial };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  localStorage.clear();
});

describe("storyteller sync", () => {
  it("does not queue or persist an extra seat at capacity", () => {
    const sync = start(game(20));

    expect(sync.commit(appendPlayer)).toBe(false);
    expect(sync.getState().pendingCount).toBe(0);
    expect(localStorage.length).toBe(0);
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the saved roster when another tab fills the last seat first", async () => {
    const initial = game(19);
    const sync = start(initial);
    const full = {
      ...initial,
      game: { ...initial.game, version: 2 },
      seats: [...initial.seats, createSeat(19)],
    };
    write.mockRejectedValueOnce(new AppError("conflict", "Roster changed"));
    read.mockResolvedValueOnce({ snapshot: full });

    expect(sync.commit(appendPlayer)).toBe(true);
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    expect(sync.getState().snapshot.seats).toEqual(full.seats);
    expect(sync.getState().saveState).toBe("player_not_added");
    expect(write).toHaveBeenCalledOnce();
  });

  it("warns about a lost offline addition while saving an unrelated rename", async () => {
    const initial = game(19);
    const sync = start(initial);
    window.dispatchEvent(new Event("offline"));
    sync.commit(appendPlayer);
    const added = sync.getState().snapshot.seats[19]!;
    sync.commit((current) =>
      patchSeat(current, added.id, { playerName: "Robin" }),
    );
    const other = initial.seats[1]!;
    sync.commit((current) =>
      patchSeat(current, other.id, { playerName: "Alex" }),
    );

    const full = {
      ...initial,
      game: { ...initial.game, version: 2 },
      seats: [...initial.seats, { ...createSeat(19), playerName: "Mira" }],
    };
    const seats = full.seats.map((seat) =>
      seat.id === other.id ? { ...seat, playerName: "Alex" } : seat,
    );
    read.mockResolvedValueOnce({ snapshot: full });
    const saved = { ...full, game: { ...full.game, version: 3 }, seats };
    write.mockResolvedValueOnce({ snapshot: saved });
    await sync.refresh();

    expect(write).toHaveBeenCalledExactlyOnceWith("ABC234", {
      expectedVersion: 2,
      seats,
    });
    expect(sync.getState()).toMatchObject({
      pendingCount: 0,
      saveState: "player_not_added",
      snapshot: saved,
    });
    expect(localStorage.length).toBe(0);
  });

  it("confirms a last seat already saved before the response was lost", async () => {
    const sync = start(game(19));
    write.mockRejectedValueOnce(new AppError("network", "Offline"));
    sync.commit(appendPlayer);
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("pending"));
    const full = sync.getState().snapshot;
    read.mockResolvedValueOnce({
      snapshot: { ...full, game: { ...full.game, version: 2 } },
    });
    await sync.refresh();

    expect(sync.getState()).toMatchObject({
      pendingCount: 0,
      saveState: "synced",
    });
    expect(write).toHaveBeenCalledOnce();
  });

  it("does not warn if an acknowledged seat was later replaced", async () => {
    const sync = start(game(19));
    const journal = pendingEdits(sync.initial.game);
    window.dispatchEvent(new Event("offline"));
    sync.commit(appendPlayer);
    journal.remove(journal.restore()[0]!);
    const full = {
      ...sync.initial,
      game: { ...sync.initial.game, version: 4 },
      seats: [...sync.initial.seats, createSeat(19)],
    };
    read.mockResolvedValue({ snapshot: full });
    await sync.refresh();

    expect(sync.getState()).toMatchObject({
      pendingCount: 0,
      saveState: "synced",
      snapshot: full,
    });
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps an unchanged background refresh silent", async () => {
    const sync = start();
    const listener = vi.fn();
    const unsubscribe = sync.subscribe(listener);
    read.mockResolvedValueOnce({ snapshot: structuredClone(sync.initial) });
    await sync.requestRefresh();
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("skips broadcasts covered by a save, before and after its response", async () => {
    const sync = start();
    const saved = game();
    saved.game.phase = "night";
    saved.game.version = 2;
    write.mockResolvedValueOnce({ snapshot: saved });
    read.mockResolvedValue({ snapshot: saved });

    sync.commit({ phase: "night" });
    void sync.requestRefresh(2);
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    await sync.requestRefresh(2);
    await sync.requestRefresh(1);

    expect(sync.getState().snapshot).toEqual(saved);
    expect(write).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
  });

  it("keeps the newest broadcast when several arrive during a read", async () => {
    const sync = start();
    const first = game();
    first.game.version = 2;
    const latest = game();
    latest.game.version = 3;
    read
      .mockResolvedValueOnce({ snapshot: first })
      .mockResolvedValueOnce({ snapshot: latest });

    const refresh = sync.requestRefresh(2);
    void sync.requestRefresh(3);
    void sync.requestRefresh(2);
    await refresh;

    expect(read).toHaveBeenCalledTimes(2);
    expect(sync.getState().snapshot).toEqual(latest);
  });

  it("keeps an unconditional refresh queued alongside a save broadcast", async () => {
    const sync = start();
    const saved = game();
    saved.game.phase = "night";
    saved.game.version = 2;
    write.mockResolvedValueOnce({ snapshot: saved });
    read.mockResolvedValueOnce({ snapshot: saved });

    sync.commit({ phase: "night" });
    void sync.requestRefresh();
    void sync.requestRefresh(2);

    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(sync.getState().snapshot).toEqual(saved);
  });

  it("backs off repeated denials, but allows a manual retry", async () => {
    const sync = start();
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

  it("waits for an authorized read before replaying a blocked write", async () => {
    const sync = start();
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

  it("recognizes an edit already saved when its response was lost", async () => {
    const sync = start();
    const offline = new AppError("network", "Offline");
    write.mockRejectedValueOnce(offline);
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("pending"));

    read.mockRejectedValueOnce(offline);
    await sync.refresh();
    expect(write).toHaveBeenCalledOnce();
    expect(sync.getState().pendingCount).toBe(1);
    expect(localStorage.length).toBe(1);

    const saved = game();
    saved.game.phase = "night";
    saved.game.version = 2;
    read.mockResolvedValueOnce({ snapshot: saved });
    await sync.refresh();
    expect(sync.getState()).toMatchObject({
      pendingCount: 0,
      snapshot: saved,
      saveState: "synced",
    });
    expect(write).toHaveBeenCalledOnce();
    expect(localStorage.length).toBe(0);
  });

  it("does not replay a restored edit that another tab saved during the initial read", async () => {
    const initial = game();
    const journal = pendingEdits(initial.game);
    const night = journal.append({ phase: "night" });
    const day = {
      ...initial,
      game: { ...initial.game, version: 3, phase: "day" as const },
    };
    read
      .mockResolvedValueOnce({ snapshot: initial })
      .mockResolvedValueOnce({ snapshot: day });

    const sync = start(initial);
    journal.remove(night);

    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    expect(sync.getState().snapshot).toEqual(day);
    expect(write).not.toHaveBeenCalled();
  });

  it("rebases a conflict once and keeps the name of a player who joined", async () => {
    const sync = start();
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

  it("does not discard an edit after a rejected read", async () => {
    const sync = start();
    window.dispatchEvent(new Event("offline"));
    sync.commit({ phase: "night" });
    read.mockRejectedValueOnce(new AppError("invalid_input", "Read failed"));
    await sync.refresh();
    expect(sync.getState().pendingCount).toBe(1);
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(1);
  });

  it("recovers a rejected write after one fresh read", async () => {
    const sync = start();
    const latest = game();
    latest.game.version = 2;
    const saved = game();
    saved.game.phase = "night";
    saved.game.version = 3;
    read.mockResolvedValueOnce({ snapshot: latest });
    write
      .mockRejectedValueOnce(new AppError("invalid_input", "Rejected"))
      .mockResolvedValueOnce({ snapshot: saved });
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith("ABC234", {
      phase: "night",
      expectedVersion: 2,
    });
    expect(sync.getState().snapshot).toEqual(saved);
  });

  it("syncs independent changes while keeping an unsaved edit through reload and backoff", async () => {
    const sync = start();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const name = { ...sync.initial.seats[0]!, playerName: "Maya" };
    const night = {
      ...sync.initial,
      game: { ...sync.initial.game, version: 2, phase: "night" as const },
    };
    const rejected = new AppError("invalid_input", "Rejected");
    read
      .mockResolvedValueOnce({ snapshot: sync.initial })
      .mockResolvedValue({ snapshot: night });
    write
      .mockRejectedValueOnce(rejected)
      .mockRejectedValueOnce(rejected)
      .mockResolvedValueOnce({ snapshot: night });
    sync.commit({ seats: [name] });
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(1));
    expect(sync.getState()).toMatchObject({
      saveState: "pending",
      snapshot: { seats: [name] },
    });
    expect(write).toHaveBeenLastCalledWith("ABC234", {
      phase: "night",
      expectedVersion: 1,
    });
    expect(localStorage.length).toBe(1);
    clock.mockReturnValue(now + 59_999);
    await sync.requestRefresh();
    expect(write).toHaveBeenCalledTimes(3);
    sync.stop();
    write.mockRejectedValueOnce(rejected).mockRejectedValueOnce(rejected);
    write.mockClear();
    const reopened = start(night);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(reopened.getState().snapshot.seats).toEqual([name]);
    clock.mockReturnValue(now + 120_000);
    write.mockResolvedValueOnce({ snapshot: { ...night, seats: [name] } });
    await reopened.requestRefresh();
    expect(reopened.getState()).toMatchObject({
      pendingCount: 0,
      saveState: "synced",
    });
    expect(localStorage.length).toBe(0);
  });

  it("respects a retry window without repeating the rejected write on every poll", async () => {
    const sync = start();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    read.mockResolvedValue({ snapshot: sync.initial });
    write.mockRejectedValue(
      new AppError("invalid_input", "Rejected", { retryAfterSeconds: 90 }),
    );
    sync.commit({ phase: "night" });
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("pending"));
    clock.mockReturnValue(now + 89_999);
    await sync.requestRefresh();
    expect(write).toHaveBeenCalledOnce();
    clock.mockReturnValue(now + 90_000);
    await sync.requestRefresh();
    expect(write).toHaveBeenCalledTimes(2);
    expect(sync.getState().pendingCount).toBe(1);
  });

  it("a corrected value supersedes the unsaved one without replaying it later", async () => {
    const sync = start();
    const original = sync.initial.seats[0]!;
    const corrected = { ...original, playerName: "Maya" };
    const saved = { ...sync.initial, seats: [corrected] };
    const invalid = new AppError("invalid_input", "Invalid");
    read
      .mockResolvedValueOnce({ snapshot: sync.initial })
      .mockResolvedValue({ snapshot: saved });
    write
      .mockRejectedValueOnce(invalid)
      .mockRejectedValueOnce(invalid)
      .mockResolvedValueOnce({ snapshot: saved });
    sync.commit({ seats: [{ ...original, playerName: "Old" }] });
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("pending"));
    sync.commit({ seats: [corrected] });
    await vi.waitFor(() => expect(sync.getState().pendingCount).toBe(0));
    await sync.requestRefresh();
    expect(sync.getState().snapshot.seats).toEqual([corrected]);
    expect(write).toHaveBeenCalledTimes(3);
    expect(localStorage.length).toBe(0);
  });

  it("keeps dependent phase changes in order until the first can be saved", async () => {
    const sync = start();
    const invalid = new AppError("invalid_input", "Rejected");
    read.mockResolvedValue({ snapshot: sync.initial });
    write.mockRejectedValueOnce(invalid).mockRejectedValueOnce(invalid);
    sync.commit({ phase: "night" });
    sync.commit({ phase: "day", dayNumber: 2 });
    await vi.waitFor(() => expect(sync.getState().saveState).toBe("pending"));
    expect(sync.getState().pendingCount).toBe(2);
    expect(write).toHaveBeenCalledTimes(2);
    expect(sync.getState().snapshot.game).toMatchObject({
      phase: "day",
      dayNumber: 2,
    });
    const night = { ...sync.initial.game, version: 2, phase: "night" as const };
    const day = { ...night, version: 3, phase: "day" as const, dayNumber: 2 };
    write
      .mockResolvedValueOnce({ snapshot: { ...sync.initial, game: night } })
      .mockResolvedValueOnce({ snapshot: { ...sync.initial, game: day } });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_001);
    await sync.requestRefresh();
    expect(write.mock.calls.slice(2)).toEqual([
      ["ABC234", { phase: "night", expectedVersion: 1 }],
      ["ABC234", { phase: "day", dayNumber: 2, expectedVersion: 2 }],
    ]);
    expect(sync.getState().pendingCount).toBe(0);
  });

  it("stops after an authorization failure", async () => {
    const sync = start();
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

  it("never sends offline edits into another game using the same code", async () => {
    const sync = start();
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

  it("keeps the newer grimoire if a read returns an older version", async () => {
    const initial = game();
    initial.game.version = 3;
    const sync = start(initial);
    read.mockResolvedValueOnce({ snapshot: game() });
    await sync.refresh();
    expect(sync.getState().snapshot.game.version).toBe(3);
    expect(sync.getState().refreshError?.code).toBe("conflict");
  });
});
