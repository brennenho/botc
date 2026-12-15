// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  PlayerSnapshot,
  StorytellerSnapshot,
  VersionedStorytellerPatch,
} from "@/lib/game-data/types";

const apiMocks = vi.hoisted(() => ({
  fetchPlayerGame: vi.fn(),
  fetchStorytellerGame: vi.fn(),
  updateStorytellerGame: vi.fn(),
}));

vi.mock("@/lib/api", () => apiMocks);
vi.mock("@/hooks/use-game-invalidation", () => ({
  useGameInvalidation: vi.fn(),
}));

import { useGameInvalidation } from "@/hooks/use-game-invalidation";
import { usePlayerGame } from "@/hooks/use-player-game";
import { useStorytellerGame } from "@/hooks/use-storyteller-game";
import { AppError } from "@/lib/app-error";
import { pendingEdits } from "@/lib/storyteller-pending";

function storytellerSnapshot(version = 1): StorytellerSnapshot {
  return {
    events: [],
    game: {
      joinCode: "ABC234",
      edition: "tb",
      phase: "setup",
      dayNumber: 1,
      version,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    seats: [
      {
        id: "seat-a",
        seatIndex: 0,
        playerName: "Alice",
        claimedByPlayer: true,
        roleId: null,
        alignment: "good",
        alive: true,
        ghostVoteAvailable: true,
        isTraveller: false,
        joinedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    gameTokens: [],
  };
}

function playerSnapshot(version = 1): PlayerSnapshot {
  const source = storytellerSnapshot(version);
  return {
    game: {
      joinCode: source.game.joinCode,
      edition: source.game.edition,
      phase: source.game.phase,
      dayNumber: source.game.dayNumber,
      version: source.game.version,
    },
    seat: source.seats[0]!,
    seats: [
      {
        id: "seat-a",
        seatIndex: 0,
        playerName: "Alice",
        occupied: true,
        publicRoleId: null,
        alive: true,
        ghostVoteAvailable: true,
        isTraveller: false,
        position: { x: 50, y: 10 },
      },
    ],
  };
}

describe("game synchronization hooks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
  });
  afterEach(() => cleanup());

  it("serializes rapid Storyteller commits with increasing server versions", async () => {
    let server = storytellerSnapshot();
    apiMocks.updateStorytellerGame.mockImplementation(
      async (_gameCode: string, update: VersionedStorytellerPatch) => {
        server = {
          ...server,
          game: {
            ...server.game,
            phase: update.phase ?? server.game.phase,
            dayNumber: update.dayNumber ?? server.game.dayNumber,
            version: server.game.version + 1,
          },
          seats: update.seats ?? server.seats,
          gameTokens: update.gameTokens ?? server.gameTokens,
        };
        return { snapshot: server };
      },
    );

    const { result } = renderHook(() =>
      useStorytellerGame("ABC234", storytellerSnapshot()),
    );

    act(() => {
      result.current.commit({ phase: "day" });
      result.current.commit({ dayNumber: 2 });
    });

    await waitFor(() => expect(result.current.saveState).toBe("idle"));
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledTimes(2);
    expect(apiMocks.updateStorytellerGame.mock.calls[0]?.[1]).toMatchObject({
      expectedVersion: 1,
      phase: "day",
    });
    expect(apiMocks.updateStorytellerGame.mock.calls[1]?.[1]).toMatchObject({
      expectedVersion: 2,
      dayNumber: 2,
    });
    expect(result.current.snapshot.game).toMatchObject({
      phase: "day",
      dayNumber: 2,
      version: 3,
    });
  });

  it("applies a manual alignment change to the selected seat while saving", async () => {
    const initial = storytellerSnapshot();
    const alice = initial.seats[0]!;
    const bob = { ...alice, id: "seat-b", seatIndex: 1, playerName: "Bob" };
    initial.seats.push(bob);
    const setAlignment = { seatId: bob.id, alignment: "evil" as const };
    const expectedSeats = [
      alice,
      { ...bob, alignment: setAlignment.alignment },
    ];
    apiMocks.updateStorytellerGame.mockResolvedValueOnce({
      snapshot: {
        ...initial,
        game: { ...initial.game, version: 2 },
        seats: expectedSeats,
      },
    });

    const { result } = renderHook(() => useStorytellerGame("ABC234", initial));
    act(() => result.current.commit({ setAlignment }));

    expect(result.current.saveState).toBe("saving");
    expect(result.current.snapshot.seats).toEqual(expectedSeats);
    await waitFor(() => expect(result.current.saveState).toBe("idle"));
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledWith("ABC234", {
      setAlignment,
      expectedVersion: 1,
    });
  });

  it("keeps working through a network failure, restores pending edits on reopen and syncs them in order", async () => {
    const offline = new AppError("network", "Offline");
    const start = storytellerSnapshot();
    apiMocks.updateStorytellerGame.mockRejectedValueOnce(offline);
    apiMocks.fetchStorytellerGame
      .mockRejectedValueOnce(offline)
      .mockResolvedValueOnce({ snapshot: start });
    const first = renderHook(() => useStorytellerGame("ABC234", start));
    act(() => first.result.current.commit({ phase: "night" }));
    await waitFor(() =>
      expect(first.result.current.refreshError).toBe(offline),
    );
    act(() => first.result.current.commit({ phase: "day", dayNumber: 2 }));
    expect(first.result.current.snapshot.game.phase).toBe("day");
    expect(first.result.current.pendingCount).toBe(2);
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledOnce();
    expect(localStorage.length).toBe(2);
    first.unmount();

    const { result } = renderHook(() => useStorytellerGame("ABC234", start));
    await waitFor(() => expect(result.current.refreshError).toBe(offline));
    expect(result.current.snapshot.game).toMatchObject({
      phase: "day",
      dayNumber: 2,
    });
    const night = storytellerSnapshot(2);
    night.game.phase = "night";
    const day = storytellerSnapshot(3);
    day.game.phase = "day";
    day.game.dayNumber = 2;
    apiMocks.updateStorytellerGame
      .mockResolvedValueOnce({ snapshot: night })
      .mockResolvedValueOnce({ snapshot: day });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(apiMocks.updateStorytellerGame.mock.calls.slice(1)).toEqual([
      ["ABC234", { phase: "night", expectedVersion: 1 }],
      ["ABC234", { phase: "day", dayNumber: 2, expectedVersion: 2 }],
    ]);
    expect(result.current.snapshot).toEqual(day);
    expect(result.current.justSynced).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it("recognizes a committed change after its response was lost", async () => {
    const recovered = storytellerSnapshot(2);
    recovered.game.phase = "night";
    apiMocks.updateStorytellerGame.mockRejectedValueOnce(
      new AppError("network", "No response"),
    );
    apiMocks.fetchStorytellerGame.mockResolvedValueOnce({
      snapshot: recovered,
    });
    const { result } = renderHook(() =>
      useStorytellerGame("ABC234", storytellerSnapshot()),
    );
    act(() => result.current.commit({ phase: "night" }));
    await waitFor(() => expect(result.current.saveState).toBe("error"));
    await act(() => result.current.refresh());
    expect(result.current.pendingCount).toBe(0);
    expect(result.current.snapshot).toEqual(recovered);
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledOnce();
  });

  it("rebases a version conflict on a player join without changing their name", async () => {
    const original = storytellerSnapshot();
    original.seats[0]!.claimedByPlayer = false;
    const joined = storytellerSnapshot(2);
    joined.seats[0]!.playerName = "Bo";
    const saved = {
      ...joined,
      game: { ...joined.game, version: 3 },
      seats: [{ ...joined.seats[0]!, alive: false }],
    };
    apiMocks.updateStorytellerGame
      .mockRejectedValueOnce(new AppError("conflict", "Version changed"))
      .mockResolvedValueOnce({ snapshot: saved });
    apiMocks.fetchStorytellerGame.mockResolvedValueOnce({ snapshot: joined });
    const { result } = renderHook(() => useStorytellerGame("ABC234", original));
    act(() =>
      result.current.commit({
        seats: [{ ...original.seats[0]!, alive: false }],
      }),
    );
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(apiMocks.updateStorytellerGame).toHaveBeenLastCalledWith("ABC234", {
      expectedVersion: 2,
      seats: saved.seats,
    });
    expect(result.current.snapshot).toEqual(saved);
  });

  it("retains edits in memory if local storage is unavailable", async () => {
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("quota");
      });
    try {
      apiMocks.updateStorytellerGame.mockRejectedValueOnce(
        new AppError("network", "Offline"),
      );
      const { result } = renderHook(() =>
        useStorytellerGame("ABC234", storytellerSnapshot()),
      );
      act(() => result.current.commit({ phase: "night" }));
      await waitFor(() => expect(result.current.saveState).toBe("error"));
      expect(result.current.memoryOnly).toBe(true);
      expect(result.current.snapshot.game.phase).toBe("night");
    } finally {
      write.mockRestore();
    }
  });

  it("keeps authorization failures terminal", async () => {
    const denied = new AppError("unauthorized", "Invalid credential");
    apiMocks.updateStorytellerGame.mockRejectedValueOnce(denied);
    const { result } = renderHook(() =>
      useStorytellerGame("ABC234", storytellerSnapshot()),
    );
    act(() => result.current.commit({ phase: "night" }));
    await waitFor(() => expect(result.current.refreshError).toBe(denied));
    act(() => result.current.commit({ phase: "day" }));
    await act(() => result.current.refresh());
    expect(result.current.pendingCount).toBe(1);
    expect(apiMocks.fetchStorytellerGame).not.toHaveBeenCalled();
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledOnce();
  });

  it("keeps new work visible while a reconnect read and a save are in flight", async () => {
    let resolveRead!: (value: { snapshot: StorytellerSnapshot }) => void;
    let resolveWrite!: (value: { snapshot: StorytellerSnapshot }) => void;
    const initial = storytellerSnapshot();
    const night = storytellerSnapshot(2);
    night.game.phase = "night";
    const day = storytellerSnapshot(3);
    day.game.phase = "day";
    apiMocks.fetchStorytellerGame.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRead = resolve;
      }),
    );
    apiMocks.updateStorytellerGame
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveWrite = resolve;
        }),
      )
      .mockResolvedValueOnce({ snapshot: day });
    const { result } = renderHook(() => useStorytellerGame("ABC234", initial));
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    act(() => result.current.commit({ phase: "night" }));
    expect(apiMocks.updateStorytellerGame).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => {
      resolveRead({ snapshot: initial });
    });
    expect(result.current.snapshot.game.phase).toBe("night");
    act(() => result.current.commit({ phase: "day" }));
    expect(result.current.snapshot.game.phase).toBe("day");
    await act(async () => {
      resolveWrite({ snapshot: night });
    });
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(result.current.snapshot).toEqual(day);
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledTimes(2);
  });

  it("only discards a permanently rejected edit by request, then syncs the rest", async () => {
    const rejected = new AppError("invalid_input", "Rejected");
    const server = storytellerSnapshot();
    const day = storytellerSnapshot(2);
    day.game.phase = "day";
    apiMocks.updateStorytellerGame
      .mockRejectedValueOnce(rejected)
      .mockResolvedValueOnce({ snapshot: day });
    apiMocks.fetchStorytellerGame.mockResolvedValueOnce({ snapshot: server });
    const { result } = renderHook(() => useStorytellerGame("ABC234", server));
    act(() => result.current.commit({ phase: "night" }));
    await waitFor(() => expect(result.current.refreshError).toBe(rejected));
    act(() => result.current.commit({ phase: "day" }));
    expect(result.current.pendingCount).toBe(2);
    act(() => result.current.discardRejectedEdit());
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(result.current.snapshot).toEqual(day);
  });

  it("never restores another game’s edits and removes expired or damaged records", () => {
    const start = storytellerSnapshot();
    const journal = pendingEdits(start.game);
    const other = pendingEdits({
      ...start.game,
      createdAt: "2026-05-02T12:00:00Z",
    });
    const otherEntry = other.append({ phase: "day" });
    const damaged = journal.append({ phase: "day" });
    localStorage.setItem(damaged.key, "bad data");
    const oldTime = Date.now() - 8 * 24 * 60 * 60 * 1000;
    const now = vi.spyOn(Date, "now").mockReturnValue(oldTime);
    const expired = pendingEdits(start.game).append({ phase: "night" });
    now.mockRestore();

    renderHook(() => useStorytellerGame("ABC234", start));
    expect(localStorage.getItem(damaged.key)).toBeNull();
    expect(localStorage.getItem(expired.key)).toBeNull();
    expect(localStorage.getItem(otherEntry.key)).not.toBeNull();
    expect(apiMocks.updateStorytellerGame).not.toHaveBeenCalled();
  });

  it("backs off automatic refreshes after a blocked read and lets the user retry immediately", async () => {
    const blocked = new AppError("access_blocked", "Blocked", {
      status: 403,
      retryAfterSeconds: 90,
    });
    apiMocks.fetchStorytellerGame
      .mockRejectedValueOnce(blocked)
      .mockResolvedValueOnce({ snapshot: storytellerSnapshot(2) })
      .mockResolvedValueOnce({ snapshot: storytellerSnapshot(3) });
    const { result } = renderHook(() =>
      useStorytellerGame("ABC234", storytellerSnapshot()),
    );
    const invalidate =
      vi.mocked(useGameInvalidation).mock.lastCall![0].onInvalidate;
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.refreshError).toBe(blocked);
    act(() => {
      void invalidate();
    });
    expect(apiMocks.fetchStorytellerGame).toHaveBeenCalledOnce();
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.refreshError).toBeNull();
    await act(async () => {
      await invalidate();
    });
    expect(result.current.snapshot.game.version).toBe(3);
  });

  it("resumes automatic refreshes only after the blocked read's retry window", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      apiMocks.fetchStorytellerGame
        .mockRejectedValueOnce(
          new AppError("access_blocked", "Blocked", { retryAfterSeconds: 90 }),
        )
        .mockResolvedValueOnce({ snapshot: storytellerSnapshot(2) });
      const { result } = renderHook(() =>
        useStorytellerGame("ABC234", storytellerSnapshot()),
      );
      const invalidate =
        vi.mocked(useGameInvalidation).mock.lastCall![0].onInvalidate;
      await act(async () => {
        await result.current.refresh();
      });
      now.mockReturnValue(90_999);
      act(() => {
        void invalidate();
      });
      expect(apiMocks.fetchStorytellerGame).toHaveBeenCalledOnce();
      now.mockReturnValue(91_000);
      await act(async () => {
        await invalidate();
      });
      expect(result.current.snapshot.game.version).toBe(2);
    } finally {
      now.mockRestore();
    }
  });

  it("queues new edits through a blocked write and waits for an authorized read before retrying", async () => {
    const blocked = new AppError("access_blocked", "Blocked", { status: 403 });
    const initial = storytellerSnapshot();
    const night = storytellerSnapshot(2);
    night.game.phase = "night";
    const day = storytellerSnapshot(3);
    day.game.phase = "day";
    apiMocks.updateStorytellerGame
      .mockRejectedValueOnce(blocked)
      .mockResolvedValueOnce({ snapshot: night })
      .mockResolvedValueOnce({ snapshot: day });
    apiMocks.fetchStorytellerGame
      .mockRejectedValueOnce(blocked)
      .mockResolvedValueOnce({ snapshot: initial });
    const { result } = renderHook(() => useStorytellerGame("ABC234", initial));
    act(() => result.current.commit({ phase: "night" }));
    await waitFor(() => expect(result.current.refreshError).toBe(blocked));
    const invalidate =
      vi.mocked(useGameInvalidation).mock.lastCall![0].onInvalidate;
    act(() => {
      result.current.commit({ phase: "day" });
      void invalidate();
    });
    expect(apiMocks.fetchStorytellerGame).not.toHaveBeenCalled();
    await act(() => result.current.refresh());
    expect(result.current.pendingCount).toBe(2);
    expect(result.current.snapshot.game.phase).toBe("day");
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledOnce();
    await act(() => result.current.refresh());
    expect(result.current.snapshot).toEqual(day);
    expect(result.current.refreshError).toBeNull();
    expect(result.current.pendingCount).toBe(0);
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledTimes(3);
  });

  it("ignores an older player refresh that resolves after a newer one", async () => {
    let resolveFirst!: (value: { snapshot: PlayerSnapshot }) => void;
    let resolveSecond!: (value: { snapshot: PlayerSnapshot }) => void;
    apiMocks.fetchPlayerGame
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const { result } = renderHook(() =>
      usePlayerGame("ABC234", "seat-a", playerSnapshot()),
    );
    act(() => {
      void result.current.refresh();
      void result.current.refresh();
    });

    const newest = playerSnapshot(3);
    newest.game.phase = "night";
    await act(async () => resolveSecond({ snapshot: newest }));
    await waitFor(() => expect(result.current.snapshot.game.version).toBe(3));

    const stale = playerSnapshot(2);
    stale.game.phase = "day";
    await act(async () => resolveFirst({ snapshot: stale }));
    expect(result.current.snapshot.game).toMatchObject({
      phase: "night",
      version: 3,
    });
  });
});
