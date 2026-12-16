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
import { captureException } from "@/lib/observability/client";

const STORYTELLER_TIMEOUT_MS = 15_000;

function fallbackCodeForStatus(status: number): AppErrorCode {
  if (status === 400) return "invalid_input";
  if (status === 401 || status === 403) return "unauthorized";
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
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError")
      throw cause;
    throw new AppError(
      "network",
      "Unable to reach the game server. Check your connection and try again.",
      { cause, retryable: true },
    );
  }

  // Game codes and seat IDs in query strings must stay out of diagnostics.
  const diagnostics = {
    method: init?.method ?? "GET",
    source: "api_client",
    status: response.status,
    url: url.split("?")[0]!,
  };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // An intermediary can return an HTML denial instead of the game API's
    // structured error. A blocked request does not invalidate the game cookie.
    if (response.status === 403) {
      const requestId =
        response.headers.get("x-vercel-id") ??
        response.headers.get("x-request-id");
      const error = new AppError(
        "access_blocked",
        "Access to the game server was blocked.",
        {
          status: response.status,
          retryable: true,
          retryAfterSeconds: retryAfterSeconds(response),
        },
      );
      captureException(error, {
        failure: "access_blocked",
        ...diagnostics,
        content_type: response.headers.get("content-type") ?? "unknown",
        ...(requestId && { request_id: requestId }),
      });
      throw error;
    }

    const error = new AppError(
      "invalid_response",
      response.ok
        ? "The game server returned an invalid response."
        : "The game server could not complete the request.",
      { status: response.status, retryable: true },
    );
    captureException(error, {
      failure: "invalid_json_response",
      ...diagnostics,
    });
    throw error;
  }

  if (!response.ok) {
    if (isApiErrorPayload(body)) {
      throw new AppError(body.error.code, body.error.message, {
        id: body.error.id,
        status: response.status,
        retryable: body.error.retryable,
        retryAfterSeconds: retryAfterSeconds(response),
      });
    }

    const error = new AppError(
      fallbackCodeForStatus(response.status),
      "The request could not be completed.",
      {
        status: response.status,
        retryable: response.status === 429 || response.status >= 500,
        retryAfterSeconds: retryAfterSeconds(response),
      },
    );
    captureException(error, {
      failure: "unrecognized_error_response",
      ...diagnostics,
    });
    throw error;
  }

  return body as T;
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
  return requestJson<{
    seatId: string;
    snapshot: PlayerSnapshot;
  }>("/api/join", {
    method: "POST",
    body: JSON.stringify({ joinCode, playerName }),
  });
}

export function fetchStorytellerGame(gameCode: string) {
  return requestJson<{ snapshot: StorytellerSnapshot }>(
    `/api/storyteller?code=${encodeURIComponent(gameCode)}`,
    { signal: AbortSignal.timeout(STORYTELLER_TIMEOUT_MS) },
  );
}

export function updateStorytellerGame(
  gameCode: string,
  patch: VersionedStorytellerPatch,
) {
  return requestJson<{ snapshot: StorytellerSnapshot }>("/api/storyteller", {
    method: "PATCH",
    signal: AbortSignal.timeout(STORYTELLER_TIMEOUT_MS),
    body: JSON.stringify({ code: gameCode, ...patch }),
  });
}

export function fetchPlayerGame(gameCode: string, seatId: string) {
  return requestJson<{ snapshot: PlayerSnapshot }>(
    `/api/player?code=${encodeURIComponent(gameCode)}&seatId=${encodeURIComponent(seatId)}`,
  );
}
