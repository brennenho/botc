import type {
  GameScript,
  PlayerSnapshot,
  StorytellerSnapshot,
  VersionedStorytellerPatch,
} from "@/lib/game-data/types";
import {
  AppError,
  isApiErrorPayload,
  type AppErrorCode,
} from "@/lib/app-error";
import { normalizeGameCode } from "@/lib/game-code";
import { captureException } from "@/lib/observability/client";

const GAME_REQUEST_TIMEOUT_MS = 15_000;

function fallbackCodeForStatus(status: number): AppErrorCode {
  if (status === 400) return "invalid_input";
  if (status === 401) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "unknown";
}

function retryAfterSeconds(response: Response) {
  const value = response.headers.get("Retry-After");
  if (!value) return undefined;
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) ? seconds : undefined;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    body = await response.json().catch((cause: unknown) => {
      // WebKit reports malformed JSON as a DOMException named SyntaxError.
      if (cause instanceof Error && cause.name === "SyntaxError") return;
      // A failed download can follow a 200. Preserve known HTTP errors like 403.
      if (response.ok) throw cause;
    });
  } catch (error) {
    // WebKit can abort a timed-out body read with a generic AbortError.
    const cause: unknown = init?.signal?.reason ?? error;
    if (cause instanceof DOMException && cause.name === "AbortError")
      throw cause;
    throw new AppError(
      "network",
      "Unable to reach the game server. Check your connection and try again.",
      { cause, retryable: true },
    );
  }

  if (response.ok && body !== undefined) return body as T;

  const { status, headers } = response;
  const retryAfter = retryAfterSeconds(response);
  if (isApiErrorPayload(body)) {
    const { code, message, id, retryable } = body.error;
    throw new AppError(code, message, {
      id,
      status,
      retryable,
      retryAfterSeconds: retryAfter,
    });
  }

  const requestId = headers.get("x-vercel-id") ?? headers.get("x-request-id");
  const diagnostics = {
    method: init?.method ?? "GET",
    source: "api_client",
    status,
    url: url.replace(/[?#].*$/, ""),
    content_type: headers.get("content-type") ?? "unknown",
    ...(requestId && { request_id: requestId }),
  };

  // A proxy can return a 403 even when the game cookie is valid.
  if (status === 403) {
    const error = new AppError(
      "access_blocked",
      "Access to the game server was blocked.",
      {
        status,
        retryable: true,
        retryAfterSeconds: retryAfter,
      },
    );
    captureException(error, { ...diagnostics, failure: error.code });
    throw error;
  }

  const invalidJson = body === undefined;
  const error = new AppError(
    invalidJson ? "invalid_response" : fallbackCodeForStatus(status),
    response.ok
      ? "The game server returned an invalid response."
      : "The game server could not complete the request.",
    {
      status,
      retryable: invalidJson || status === 429 || status >= 500,
      retryAfterSeconds: retryAfter,
    },
  );
  captureException(error, {
    ...diagnostics,
    failure: invalidJson
      ? "invalid_json_response"
      : "unrecognized_error_response",
  });
  throw error;
}

export function createGame(edition: GameScript, playerCount: number) {
  return requestJson<{
    snapshot: StorytellerSnapshot;
  }>("/api/games", {
    method: "POST",
    body: JSON.stringify({ edition, playerCount }),
  });
}

export function joinGame(joinCode: string, playerName: string) {
  const join = () =>
    requestJson<{
      seatId: string;
      snapshot: PlayerSnapshot;
    }>("/api/join", {
      method: "POST",
      signal: AbortSignal.timeout(GAME_REQUEST_TIMEOUT_MS),
      body: JSON.stringify({ joinCode, playerName }),
    });

  // Let the first tab establish its join cookie before another tab submits.
  const lock = `botc:join:${normalizeGameCode(joinCode)}`;
  return navigator.locks ? navigator.locks.request(lock, join) : join();
}

export function fetchStorytellerGame(gameCode: string) {
  return requestJson<{ snapshot: StorytellerSnapshot }>(
    `/api/storyteller?code=${encodeURIComponent(gameCode)}`,
    { signal: AbortSignal.timeout(GAME_REQUEST_TIMEOUT_MS) },
  );
}

export function updateStorytellerGame(
  gameCode: string,
  patch: VersionedStorytellerPatch,
) {
  return requestJson<{ snapshot: StorytellerSnapshot }>("/api/storyteller", {
    method: "PATCH",
    signal: AbortSignal.timeout(GAME_REQUEST_TIMEOUT_MS),
    body: JSON.stringify({ code: gameCode, ...patch }),
  });
}

export function fetchPlayerGame(gameCode: string, seatId: string) {
  return requestJson<{ snapshot: PlayerSnapshot }>(
    `/api/player?code=${encodeURIComponent(gameCode)}&seatId=${encodeURIComponent(seatId)}`,
  );
}
