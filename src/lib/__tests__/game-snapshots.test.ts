import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getPlayerSnapshotByCode,
  getStorytellerSnapshotByCode,
  updateStorytellerGameByCode,
} from "@/lib/server/store";
import { hashToken } from "@/lib/server/tokens";

vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co/",
    SUPABASE_SECRET_KEY: "test-secret",
  },
}));

const seat = {
  id: "seat-1",
  seat_index: 0,
  player_name: "Alice",
  player_token_hash: hashToken("player"),
  role_id: "chef",
  alignment: "good",
  alive: true,
  ghost_vote_available: true,
  joined_at: "2026-08-10T00:00:00Z",
};

const position = {
  id: "token-1",
  seat_id: seat.id,
  token_type: "custom",
  role_id: null,
  label: "Player Position",
  position: 0,
  metadata: { kind: "player-position", canvasPosition: { x: 18, y: 72 } },
};

const phaseStarted = {
  kind: "phase_started",
  phase: "night",
  dayNumber: 1,
  gameVersion: 2,
  ordinal: 0,
  occurredAt: seat.joined_at,
};

// The next committed move kills Alice and clears her position. Any separate
// reads of the child tables after the game read would see that newer state.
function mockConcurrentMove(gameTokens: unknown[] = [position]) {
  const send = vi.fn(async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/seats"))
      return Response.json([{ ...seat, alive: false }]);
    if (!url.pathname.endsWith("/games")) return Response.json([]);

    const select = url.searchParams.get("select") ?? "";
    return Response.json([
      {
        id: "game-1",
        join_code: "ABC234",
        edition: "tb",
        custom_script: null,
        phase: "night",
        day_number: 1,
        version: 2,
        storyteller_token_hash: hashToken("storyteller"),
        created_at: seat.joined_at,
        updated_at: seat.joined_at,
        seats: select.includes("seats(") ? [seat] : undefined,
        game_tokens: select.includes("game_tokens(") ? gameTokens : undefined,
        game_events: select.includes("game_events(")
          ? [phaseStarted]
          : undefined,
      },
    ]);
  });
  vi.stubGlobal("fetch", send);
  return send;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { status: 200, body: [], code: "not_found" },
  { status: 400, body: { message: "Query failed" }, code: "unavailable" },
])(
  "rejects the Storyteller update with $code before writing",
  async ({ status, body, code }) => {
    const send = vi.fn(async () => Response.json(body, { status }));
    vi.stubGlobal("fetch", send);

    await expect(
      updateStorytellerGameByCode("ABC234", "storyteller", 1, { phase: "day" }),
    ).rejects.toMatchObject({ code });
    expect(send).toHaveBeenCalledOnce();
  },
);

describe("game snapshot consistency", () => {
  it("reads the Storyteller's roster, tokens and history at the game version", async () => {
    const send = mockConcurrentMove();
    const snapshot = await getStorytellerSnapshotByCode(
      "ABC234",
      "storyteller",
    );
    expect(snapshot).toMatchObject({
      game: { version: 2 },
      seats: [{ alive: true }],
      gameTokens: [{ id: "token-1" }],
      events: [phaseStarted],
    });
    expect(snapshot.game).not.toHaveProperty("storyteller_token_hash");
    expect(snapshot.seats[0]).not.toHaveProperty("player_token_hash");
    expect(send).toHaveBeenCalledOnce();
    const query = new URL(send.mock.calls[0]![0]).searchParams;
    expect(query.get("seats.order")).toBe("seat_index.asc");
    expect(query.get("game_tokens.order")).toBe("position.asc");
    expect(query.get("game_events.order")).toBe(
      "game_version.desc,ordinal.desc",
    );
    expect(query.has("game_tokens.token_type")).toBe(false);
  });

  it("chooses the same legacy position in both views regardless of row order", async () => {
    const duplicate = {
      ...position,
      id: "token-2",
      metadata: { ...position.metadata, canvasPosition: { x: 80, y: 40 } },
    };
    const later = { ...duplicate, id: "token-0", position: 1 };
    mockConcurrentMove([duplicate, position, later]);
    const host = await getStorytellerSnapshotByCode("ABC234", "storyteller");
    mockConcurrentMove([later, position, duplicate]);
    const player = await getPlayerSnapshotByCode("ABC234", seat.id, "player");

    expect(host.gameTokens).toMatchObject([{ id: position.id }]);
    expect(player.seats[0]?.position).toEqual(position.metadata.canvasPosition);
  });

  it("keeps the first visible bluff when an older game has duplicate slots or characters", async () => {
    const chef = {
      id: "first",
      seat_id: null,
      token_type: "bluff",
      role_id: "chef",
      label: "Chef",
      position: 0,
      metadata: {},
    };
    mockConcurrentMove([
      position,
      chef,
      { ...chef, id: "same-slot", role_id: "monk", label: "Monk" },
      { ...chef, id: "same-role", position: 1 },
    ]);
    const snapshot = await getStorytellerSnapshotByCode(
      "ABC234",
      "storyteller",
    );
    expect(snapshot.gameTokens.map((token) => token.id)).toEqual([
      position.id,
      chef.id,
    ]);
  });

  it("reads the player's seat and public positions together without history", async () => {
    const send = mockConcurrentMove();
    const snapshot = await getPlayerSnapshotByCode("ABC234", seat.id, "player");
    expect(snapshot).toMatchObject({
      game: { version: 2 },
      seat: { alive: true, roleId: "chef" },
      seats: [{ alive: true, position: { x: 18, y: 72 } }],
    });
    expect(snapshot.seat).not.toHaveProperty("player_token_hash");
    expect(snapshot.seats[0]).not.toHaveProperty("roleId");
    expect(snapshot).not.toHaveProperty("events");
    expect(send).toHaveBeenCalledOnce();
    const query = new URL(send.mock.calls[0]![0]).searchParams;
    expect(query.get("select")).not.toContain("game_events");
    expect(query.get("game_tokens.token_type")).toBe("eq.custom");
  });
});
