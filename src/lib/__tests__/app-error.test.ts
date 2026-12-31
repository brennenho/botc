import { afterEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@/lib/observability/client", () => ({ captureException }));
vi.mock("@/lib/observability/logger", () => ({
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

import {
  fetchPlayerGame,
  fetchStorytellerGame,
  updateStorytellerGame,
} from "@/lib/api";
import { AppError, isApiErrorPayload, toAppError } from "@/lib/app-error";
import { gameRouteError, rateLimitResponse } from "@/lib/server/route-errors";
import { GameStoreError } from "@/lib/server/errors";

const routeContext = {
  operation: "load_player_game",
  request: new Request("https://botc.town/api/player?code=ABC234", {
    headers: { "x-vercel-id": "iad1::request-123" },
  }),
};

function interruptedResponse(cause: Error) {
  return new Response(
    new ReadableStream({ start: (controller) => controller.error(cause) }),
  );
}

afterEach(() => {
  captureException.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("application errors", () => {
  it("recognizes the structured API error contract", () => {
    expect(
      isApiErrorPayload({
        error: {
          code: "unavailable",
          id: "error-123",
          message: "Service unavailable.",
          retryable: true,
        },
      }),
    ).toBe(true);
    expect(isApiErrorPayload({ error: "Service unavailable." })).toBe(false);
    expect(
      isApiErrorPayload({
        error: { code: "made_up", message: "Unknown", retryable: false },
      }),
    ).toBe(false);
  });

  it("preserves an existing application error", () => {
    const error = new AppError("network", "Offline", { retryable: true });
    expect(toAppError(error)).toBe(error);
  });

  it("maps store errors to the public API contract", async () => {
    const response = gameRouteError(
      new GameStoreError("not_found", "Game not found."),
      "Unable to load game.",
      routeContext,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "not_found",
        message: "Game not found.",
        retryable: false,
      },
    });
  });

  it("includes rate-limit recovery metadata", async () => {
    const response = rateLimitResponse(12, routeContext);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("12");
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "rate_limited",
        message: "Too many requests. Wait a moment and try again.",
        retryable: true,
      },
    });
  });
});

describe("API request errors", () => {
  it("preserves server error codes and retry timing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: "rate_limited",
              id: "error-456",
              message: "Wait before trying again.",
              retryable: true,
            },
          }),
          {
            status: 429,
            headers: {
              "Content-Type": "application/json",
              "Retry-After": "9",
            },
          },
        ),
      ),
    );

    await expect(fetchPlayerGame("ABC234", "seat-id")).rejects.toMatchObject({
      name: "AppError",
      code: "rate_limited",
      id: "error-456",
      status: 429,
      retryable: true,
      retryAfterSeconds: 9,
    });
  });

  it("normalizes network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));

    await expect(fetchPlayerGame("ABC234", "seat-id")).rejects.toMatchObject({
      name: "AppError",
      code: "network",
      retryable: true,
    });
  });

  it("treats a dropped player refresh after HTTP 200 as a network failure", async () => {
    vi.stubGlobal("fetch", async () =>
      interruptedResponse(new TypeError("Load failed")),
    );

    await expect(fetchPlayerGame("ABC234", "seat-id")).rejects.toMatchObject({
      code: "network",
      retryable: true,
    });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("recognizes a save timeout when WebKit aborts the response body", async () => {
    const timeout = new DOMException("Timed out", "TimeoutError");
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(
      AbortSignal.abort(timeout),
    );
    vi.stubGlobal("fetch", async () =>
      interruptedResponse(new DOMException("Aborted", "AbortError")),
    );

    await expect(
      updateStorytellerGame("ABC234", { expectedVersion: 1, phase: "night" }),
    ).rejects.toMatchObject({ code: "network", retryable: true });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("preserves cancellation while reading a storyteller refresh", async () => {
    const abort = new DOMException("Canceled", "AbortError");
    vi.stubGlobal("fetch", async () => interruptedResponse(abort));

    await expect(fetchStorytellerGame("ABC234")).rejects.toBe(abort);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("reports malformed JSON when WebKit rejects with a DOMException", async () => {
    const response = new Response("not-json");
    vi.spyOn(response, "json").mockRejectedValue(
      new DOMException("Invalid JSON", "SyntaxError"),
    );
    vi.stubGlobal("fetch", async () => response);

    await expect(fetchStorytellerGame("ABC234")).rejects.toMatchObject({
      code: "invalid_response",
    });
    expect(captureException).toHaveBeenCalledOnce();
  });

  it.each([
    ["GET", "text/html", "<html>blocked</html>"],
    ["PATCH", "text/html", "<html>blocked</html>"],
    ["GET", "application/json", '{"message":"blocked"}'],
  ])(
    "treats an unexpected %s 403 (%s) as retryable",
    async (method, contentType, body) => {
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(body, {
            status: 403,
            headers: {
              "Content-Type": contentType,
              "x-vercel-id": "request-id",
              "Retry-After": "90",
            },
          }),
      );
      const request =
        method === "GET"
          ? fetchStorytellerGame("ABC234")
          : updateStorytellerGame("ABC234", {
              expectedVersion: 1,
              phase: "night",
            });
      await expect(request).rejects.toMatchObject({
        code: "access_blocked",
        status: 403,
        retryable: true,
        retryAfterSeconds: 90,
      });
      expect(captureException.mock.calls[0]?.[0]).not.toHaveProperty("cause");
      expect(captureException).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: "access_blocked" }),
        {
          failure: "access_blocked",
          method,
          source: "api_client",
          status: 403,
          url: "/api/storyteller",
          content_type: contentType,
          request_id: "request-id",
        },
      );
    },
  );

  it("keeps a structured denial on the existing credential error path", async () => {
    const error = {
      code: "unauthorized",
      message: "Invalid credential.",
      retryable: false,
    };
    vi.stubGlobal("fetch", async () =>
      Response.json({ error }, { status: 403 }),
    );
    await expect(fetchStorytellerGame("ABC234")).rejects.toMatchObject(error);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("keeps identifiers out of unexpected JSON error reports", async () => {
    vi.stubGlobal("fetch", async () => Response.json({}, { status: 502 }));
    await expect(fetchPlayerGame("ABC234", "seat-id")).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(captureException).toHaveBeenCalledWith(
      expect.any(AppError),
      expect.objectContaining({
        failure: "unrecognized_error_response",
        url: "/api/player",
      }),
    );
  });

  it.each([200, 502])("reports malformed JSON on HTTP %i", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("not-json", {
          status,
          headers: {
            "Content-Type": "text/plain",
            "x-request-id": "request-id",
          },
        }),
      ),
    );

    const request = fetchPlayerGame("ABC234", "seat-id");

    await expect(request).rejects.toMatchObject({
      name: "AppError",
      code: "invalid_response",
      status,
      retryable: true,
    });
    expect(captureException.mock.calls[0]?.[0]).not.toHaveProperty("cause");
    expect(captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: "invalid_response" }),
      {
        failure: "invalid_json_response",
        method: "GET",
        url: "/api/player",
        source: "api_client",
        status,
        content_type: "text/plain",
        request_id: "request-id",
      },
    );
  });
});
