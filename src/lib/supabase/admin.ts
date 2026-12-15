import { setTimeout as delay } from "node:timers/promises";

import { createClient } from "@supabase/supabase-js";

import { env } from "@/env";

// Retry only a future-issued JWT rejection. PostgREST checks the token before
// executing an RPC, so this cannot replay an already committed create or join.
const fetchWithClockSkewRetry: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (
    response.status !== 401 ||
    typeof input !== "string" ||
    !new URL(input).pathname.startsWith("/rest/v1/") ||
    (init?.body != null && typeof init.body !== "string")
  ) {
    return response;
  }

  const error: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (
    !error ||
    typeof error !== "object" ||
    !("code" in error) ||
    error.code !== "PGRST303" ||
    !("message" in error) ||
    error.message !== "JWT issued at future"
  ) {
    return response;
  }

  await delay(1000, undefined, { signal: init?.signal ?? undefined });
  return fetch(input, init);
};

function createSupabaseAdmin() {
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    global: { fetch: fetchWithClockSkewRetry },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

let supabaseAdmin: ReturnType<typeof createSupabaseAdmin> | undefined;

export function getSupabaseAdmin() {
  supabaseAdmin ??= createSupabaseAdmin();

  return supabaseAdmin;
}
