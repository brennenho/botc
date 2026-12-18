// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  PlayerSnapshot,
  StorytellerSnapshot,
  Phase,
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

function storytellerSnapshot(
  version = 1,
  phase: Phase = "setup",
  dayNumber = 1,
): StorytellerSnapshot {
  return {
    events: [],
    game: {
      joinCode: "ABC234",
      edition: "tb",
      phase,
      dayNumber,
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
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("serializes rapid Storyteller commits with increasing server versions", async () => {
    apiMocks.updateStorytellerGame
      .mockResolvedValueOnce({ snapshot: storytellerSnapshot(2, "day") })
      .mockResolvedValueOnce({ snapshot: storytellerSnapshot(3, "day", 2) });
    const { result } = renderHook(() =>
      useStorytellerGame(storytellerSnapshot()),
    );

    act(() => {
      result.current.commit({ phase: "day" });
      result.current.commit({ dayNumber: 2 });
    });

    await waitFor(() => expect(result.current.saveState).toBe("idle"));
    expect(apiMocks.updateStorytellerGame.mock.calls).toEqual([
      ["ABC234", { phase: "day", expectedVersion: 1 }],
      ["ABC234", { dayNumber: 2, expectedVersion: 2 }],
    ]);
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

    const { result } = renderHook(() => useStorytellerGame(initial));
    act(() => {
      result.current.commit({ setAlignment });
    });

    expect(result.current.saveState).toBe("saving");
    expect(result.current.snapshot.seats).toEqual(expectedSeats);
    await waitFor(() => expect(result.current.saveState).toBe("idle"));
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledWith("ABC234", {
      setAlignment,
      expectedVersion: 1,
    });
  });

  it("restores pending edits once when React restarts effects", async () => {
    const initial = storytellerSnapshot();
    pendingEdits(initial.game).append({ phase: "night" });
    apiMocks.fetchStorytellerGame.mockResolvedValue({ snapshot: initial });
    apiMocks.updateStorytellerGame.mockResolvedValue({
      snapshot: storytellerSnapshot(2, "night"),
    });

    const { result } = renderHook(() => useStorytellerGame(initial), {
      reactStrictMode: true,
    });
    await waitFor(() => expect(result.current.saveState).toBe("synced"));
    expect(result.current.snapshot.game.phase).toBe("night");
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledOnce();
    expect(localStorage.length).toBe(0);
  });

  it("retains edits in memory if local storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const { result } = renderHook(() =>
      useStorytellerGame(storytellerSnapshot()),
    );
    act(() => {
      window.dispatchEvent(new Event("offline"));
      result.current.commit({ phase: "night" });
    });
    expect(result.current.memoryOnly).toBe(true);
    expect(result.current.snapshot.game.phase).toBe("night");
  });

  it("keeps new work visible while a reconnect read and a save are in flight", async () => {
    let resolveRead!: (value: { snapshot: StorytellerSnapshot }) => void;
    let resolveWrite!: (value: { snapshot: StorytellerSnapshot }) => void;
    const initial = storytellerSnapshot();
    const night = storytellerSnapshot(2, "night");
    const day = storytellerSnapshot(3, "day");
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
    const { result } = renderHook(() => useStorytellerGame(initial));
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    act(() => {
      result.current.commit({ phase: "night" });
    });
    expect(apiMocks.updateStorytellerGame).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await act(async () => {
      resolveRead({ snapshot: initial });
    });
    expect(result.current.snapshot.game.phase).toBe("night");
    act(() => {
      result.current.commit({ phase: "day" });
    });
    expect(result.current.snapshot.game.phase).toBe("day");
    await act(async () => {
      resolveWrite({ snapshot: night });
    });
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
    expect(result.current.snapshot).toEqual(day);
    expect(apiMocks.updateStorytellerGame).toHaveBeenCalledTimes(2);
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
      useStorytellerGame(storytellerSnapshot()),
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

  it("only skips player broadcasts covered by a successful snapshot", async () => {
    apiMocks.fetchPlayerGame
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValue({ snapshot: playerSnapshot(3) });
    const { result } = renderHook(() =>
      usePlayerGame("ABC234", "seat-a", playerSnapshot(2)),
    );
    const invalidate = (version?: number) =>
      vi.mocked(useGameInvalidation).mock.lastCall![0].onInvalidate(version);

    await act(async () => invalidate(2));
    await act(async () => invalidate(1));
    expect(apiMocks.fetchPlayerGame).not.toHaveBeenCalled();

    await act(async () => invalidate(3));
    expect(result.current.refreshError).not.toBeNull();
    await act(async () => invalidate(3));
    expect(result.current.snapshot.game.version).toBe(3);
    await act(async () => invalidate(3));
    expect(apiMocks.fetchPlayerGame).toHaveBeenCalledTimes(2);

    await act(async () => invalidate());
    expect(apiMocks.fetchPlayerGame).toHaveBeenCalledTimes(3);
  });

  it("keeps the player's role when a later refresh returns an older game version", async () => {
    const assigned = playerSnapshot(3);
    assigned.seat.roleId = "chef";
    const cleared = playerSnapshot(4);
    apiMocks.fetchPlayerGame
      .mockResolvedValueOnce({ snapshot: assigned })
      .mockResolvedValueOnce({ snapshot: playerSnapshot(2) })
      .mockResolvedValueOnce({ snapshot: cleared });
    const { result } = renderHook(() =>
      usePlayerGame("ABC234", "seat-a", playerSnapshot()),
    );

    await act(result.current.refresh);
    expect(result.current.snapshot).toEqual(assigned);

    await act(result.current.refresh);
    expect(result.current.snapshot).toEqual(assigned);
    expect(result.current.isRefreshing).toBe(false);
    expect(result.current.refreshError).toBeNull();

    await act(result.current.refresh);
    expect(result.current.snapshot).toEqual(cleared);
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
