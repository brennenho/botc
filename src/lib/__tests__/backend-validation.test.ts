import { describe, expect, it } from "vitest";

import {
  joinGameSchema,
  storytellerPatchSchema,
} from "@/lib/server/validation";
import {
  createJoinCode,
  hashToken,
  tokenMatchesHash,
} from "@/lib/server/tokens";

const seat = {
  id: "31ba8fd3-cd2e-4ad9-a415-d2ab3c16b815",
  seatIndex: 0,
  playerName: "Player 1",
  claimedByPlayer: true,
  roleId: "washerwoman",
  alignment: "good" as const,
  alive: true,
  ghostVoteAvailable: true,
  isTraveller: false,
  joinedAt: "2026-08-12T07:00:00+00:00",
};

describe("backend request validation", () => {
  it("normalizes codes and trims player names", () => {
    expect(
      joinGameSchema.parse({
        joinCode: " ab2cd3 ",
        playerName: "  Ada  ",
      }),
    ).toEqual({ joinCode: "AB2CD3", playerName: "Ada" });
  });

  it("rejects whitespace-only player names", () => {
    expect(() =>
      joinGameSchema.parse({ joinCode: "AB2CD3", playerName: "   " }),
    ).toThrow();
  });

  it.each([
    [40, true],
    [41, false],
  ] as const)(
    "checks %i-character names on both join and rename",
    (length, accepted) => {
      const playerName = "A".repeat(length);
      const join = joinGameSchema.safeParse({ joinCode: "AB2CD3", playerName });
      const rename = storytellerPatchSchema.safeParse({
        code: "AB2CD3",
        expectedVersion: 1,
        seats: [{ ...seat, playerName }],
      });
      expect(join.success).toBe(accepted);
      expect(rename.success).toBe(accepted);
    },
  );

  it("requires optimistic versioning and rejects unsupported roles", () => {
    expect(() =>
      storytellerPatchSchema.parse({ code: "AB2CD3", seats: [seat] }),
    ).toThrow();
    expect(() =>
      storytellerPatchSchema.parse({
        code: "AB2CD3",
        expectedVersion: 1,
        seats: [{ ...seat, roleId: "not-a-supported-role" }],
      }),
    ).toThrow();
  });

  it("requires a game update but allows clearing seats or tokens", () => {
    const request = { code: "AB2CD3", expectedVersion: 1 };
    expect(storytellerPatchSchema.safeParse(request).success).toBe(false);
    for (const patch of [{ seats: [] }, { gameTokens: [] }]) {
      const input = { ...request, ...patch };
      expect(storytellerPatchSchema.parse(input)).toEqual(input);
    }
  });

  it("accepts compatibility seat fields without making them mutable payload fields", () => {
    const result = storytellerPatchSchema.parse({
      code: "AB2CD3",
      expectedVersion: 4,
      seats: [seat],
    });

    expect(result.expectedVersion).toBe(4);
    expect(result.seats?.[0]?.claimedByPlayer).toBe(true);
  });

  it("only accepts Demon bluffs with distinct roles in distinct tray slots", () => {
    const bluff = {
      id: crypto.randomUUID(),
      seatId: null,
      tokenType: "bluff",
      roleId: "chef",
      label: "Chef",
      position: 0,
      metadata: {},
    };
    const second = {
      ...bluff,
      id: crypto.randomUUID(),
      position: 2,
      roleId: "monk",
      label: "Monk",
    };
    const valid = (token: unknown) =>
      storytellerPatchSchema.safeParse({
        code: "AB2CD3",
        expectedVersion: 1,
        gameTokens: [bluff, token],
      }).success;

    expect(valid(second)).toBe(true);
    expect(valid({ ...second, position: 0 })).toBe(false);
    expect(valid({ ...second, position: 3 })).toBe(false);
    expect(valid({ ...second, roleId: "chef" })).toBe(false);
    expect(valid({ ...second, roleId: null })).toBe(false);
  });

  it("accepts the alignment toggle only as a standalone action", () => {
    const toggle = {
      code: "AB2CD3",
      expectedVersion: 4,
      setAlignment: { seatId: seat.id, alignment: "evil" },
    };
    expect(storytellerPatchSchema.parse(toggle)).toEqual(toggle);
    expect(
      storytellerPatchSchema.safeParse({ ...toggle, seats: [seat] }).success,
    ).toBe(false);
  });
});

describe("server credentials", () => {
  it("compares credentials against their stored hashes", () => {
    const hash = hashToken("st_secret");

    expect(tokenMatchesHash("st_secret", hash)).toBe(true);
    expect(tokenMatchesHash("st_other", hash)).toBe(false);
    expect(tokenMatchesHash("st_secret", "malformed")).toBe(false);
  });

  it("creates six-character human-readable join codes", () => {
    expect(createJoinCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
});
