import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

import { POST } from "@/app/api/join/route";
import { GameStoreError } from "@/lib/server/errors";
import { getPlayerSnapshotByCode, joinGame } from "@/lib/server/store";

vi.mock("@/env", () => ({ env: { NODE_ENV: "test" } }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/server/store", () => ({
  getPlayerSnapshotByCode: vi.fn(),
  joinGame: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

function postJoin(path: string, cookie = "") {
  return POST(
    new NextRequest(`https://botc.town${path}`, {
      method: "POST",
      headers: { cookie },
      body: JSON.stringify({ joinCode: "ABC234", playerName: "Alice" }),
    }),
  );
}

it("does not allocate a seat or redirect again if the browser rejected the cookie", async () => {
  const response = await postJoin("/api/join?claim");
  expect(response.status).toBe(400);
  expect(joinGame).not.toHaveBeenCalled();
});

it("preserves the pending cookie when the claim outcome is uncertain", async () => {
  const prepare = await postJoin("/api/join");
  const cookie = prepare.cookies.getAll()[0]!;
  vi.mocked(joinGame).mockRejectedValueOnce(
    new GameStoreError("unavailable", "Unable to load the joined seat."),
  );
  const response = await postJoin(
    "/api/join?claim",
    `${cookie.name}=${cookie.value}`,
  );
  expect(response.status).toBe(503);
  expect(response.headers.has("set-cookie")).toBe(false);
});

it("does not start a new claim when the existing seat lookup fails", async () => {
  vi.mocked(getPlayerSnapshotByCode).mockRejectedValueOnce(
    new GameStoreError("unavailable", "Unable to load game."),
  );
  const response = await postJoin("/api/join", "botc_pl_ABC234_seat=player");
  expect(response.status).toBe(503);
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(joinGame).not.toHaveBeenCalled();
});

it.each(["not_found", "unauthorized"] as const)(
  "allows a fresh join when the previous seat returns %s",
  async (code) => {
    vi.mocked(getPlayerSnapshotByCode).mockRejectedValueOnce(
      new GameStoreError(code, "Stale seat."),
    );
    const response = await postJoin("/api/join", "botc_pl_ABC234_seat=player");
    expect(response.status).toBe(307);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(joinGame).not.toHaveBeenCalled();
  },
);
