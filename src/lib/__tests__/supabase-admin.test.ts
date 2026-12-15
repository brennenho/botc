import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getSupabaseAdmin } from "@/lib/supabase/admin";

vi.mock("node:timers/promises", () => ({ setTimeout: vi.fn() }));
vi.mock("@/env", () => ({
  env: {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co/",
    SUPABASE_SECRET_KEY: "test-secret",
  },
}));

const future = { code: "PGRST303", message: "JWT issued at future" };

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("Supabase admin requests", () => {
  it.each(["botc_create_game", "botc_join_game"])(
    "retries a rejected %s once with identical arguments",
    async (rpc) => {
      const send = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(future, { status: 401 }))
        .mockResolvedValueOnce(Response.json([{ game_version: 1 }]));
      vi.stubGlobal("fetch", send);
      const result = await getSupabaseAdmin().rpc(rpc, {
        p_join_code: "ABC234",
      });
      expect(result).toMatchObject({
        data: [{ game_version: 1 }],
        error: null,
      });
      expect(delay).toHaveBeenCalledExactlyOnceWith(
        1000,
        undefined,
        expect.any(Object),
      );
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    },
  );

  it("recovers a read without repeating a successful RPC", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ game_version: 1 }]))
      .mockResolvedValueOnce(Response.json(future, { status: 401 }))
      .mockResolvedValueOnce(Response.json([{ id: "game" }]));
    vi.stubGlobal("fetch", send);
    const admin = getSupabaseAdmin();
    await admin.rpc("botc_create_game", {});
    const result = await admin.from("games").select("id");
    expect(result.data).toEqual([{ id: "game" }]);
    expect(send.mock.calls.map(([, init]) => init?.method)).toEqual([
      "POST",
      "GET",
      "GET",
    ]);
  });

  it("returns the second rejection to the store if clock skew persists", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json(future, { status: 401 }));
    vi.stubGlobal("fetch", send);
    const result = await getSupabaseAdmin().from("games").select("id");
    expect(result).toMatchObject({ error: future, status: 401 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, { ...future, message: "JWT expired" }],
    [401, { ...future, code: "PGRST301" }],
    [403, future],
    [503, future],
  ] as const)(
    "does not replay a write after %i with %o",
    async (status, error) => {
      const send = vi.fn().mockResolvedValue(Response.json(error, { status }));
      vi.stubGlobal("fetch", send);
      const result = await getSupabaseAdmin().rpc("botc_join_game", {});
      expect(result.error).toMatchObject(error);
      expect(send).toHaveBeenCalledOnce();
    },
  );

  it("does not replay a write if the response was lost", async () => {
    const send = vi.fn().mockRejectedValue(new TypeError("Network failure"));
    vi.stubGlobal("fetch", send);
    const result = await getSupabaseAdmin().rpc("botc_create_game", {});
    expect(result.error).toBeTruthy();
    expect(send).toHaveBeenCalledOnce();
  });
});
