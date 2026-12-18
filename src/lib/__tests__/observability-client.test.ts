import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const posthog = {
  capture: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
  startSessionRecording: vi.fn(),
  stopSessionRecording: vi.fn(),
};
const loadPostHog = vi.fn(() => ({ default: posthog }));
const mockEnv = vi.hoisted(() => ({
  NEXT_PUBLIC_DISABLE_OBSERVABILITY: "false",
  NEXT_PUBLIC_POSTHOG_HOST: "https://posthog.invalid",
  NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "test-token",
}));

vi.mock("@/env", () => ({ env: mockEnv }));

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.resetModules();
  vi.resetAllMocks();
  vi.doMock("posthog-js", loadPostHog);
  mockEnv.NEXT_PUBLIC_DISABLE_OBSERVABILITY = "false";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.doUnmock("posthog-js");
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("client observability", () => {
  it("shares one startup import and delivers early events and exceptions in order", async () => {
    const { initializeClientObservability, trackEvent, captureException } =
      await import("@/lib/observability/client");
    const error = new Error("early failure");
    expect(loadPostHog).not.toHaveBeenCalled();

    const ready = initializeClientObservability();
    trackEvent("game_joined", { actor_role: "player" });
    captureException(error, { source: "startup" });
    await ready;

    expect(loadPostHog).toHaveBeenCalledOnce();
    expect(posthog.init).toHaveBeenCalledOnce();
    expect(posthog.capture).toHaveBeenCalledOnce();
    expect(posthog.captureException).toHaveBeenCalledExactlyOnceWith(error, {
      source: "startup",
    });
    expect(posthog.init).toHaveBeenCalledBefore(posthog.capture);
    expect(posthog.capture).toHaveBeenCalledBefore(posthog.captureException);
  });

  it("captures player events with session replay disabled", async () => {
    const { trackEvent } = await import("@/lib/observability/client");

    trackEvent("game_joined", { actor_role: "player" });
    await vi.dynamicImportSettled();

    expect(posthog.init).toHaveBeenCalledWith(
      mockEnv.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN,
      expect.objectContaining({ disable_session_recording: true }),
    );
    expect(posthog.capture).toHaveBeenCalledWith("game_joined", {
      actor_role: "player",
    });
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("starts and stops storyteller replay using the project recording rules", async () => {
    const { startStorytellerSessionReplay } =
      await import("@/lib/observability/client");

    const stopReplay = startStorytellerSessionReplay();
    await vi.dynamicImportSettled();
    expect(posthog.startSessionRecording).toHaveBeenCalledExactlyOnceWith();
    expect(posthog.stopSessionRecording).not.toHaveBeenCalled();

    stopReplay();
    expect(posthog.stopSessionRecording).toHaveBeenCalledOnce();
  });

  it("never starts replay if the storyteller leaves before the SDK loads", async () => {
    const { startStorytellerSessionReplay } =
      await import("@/lib/observability/client");

    const stopReplay = startStorytellerSessionReplay();
    stopReplay();
    await vi.dynamicImportSettled();

    expect(posthog.init).toHaveBeenCalledOnce();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
    expect(posthog.stopSessionRecording).not.toHaveBeenCalled();
  });

  it("honors the explicit observability kill switch", async () => {
    mockEnv.NEXT_PUBLIC_DISABLE_OBSERVABILITY = "true";
    const {
      initializeClientObservability,
      startStorytellerSessionReplay,
      trackEvent,
    } = await import("@/lib/observability/client");

    await initializeClientObservability();
    trackEvent("game_joined", { actor_role: "player" });
    const stopReplay = startStorytellerSessionReplay();
    stopReplay();
    await vi.dynamicImportSettled();

    expect(loadPostHog).not.toHaveBeenCalled();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
    expect(posthog.stopSessionRecording).not.toHaveBeenCalled();
  });

  it("keeps observability disabled outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const { initializeClientObservability, trackEvent } =
      await import("@/lib/observability/client");

    await initializeClientObservability();
    trackEvent("game_joined", { actor_role: "player" });
    await vi.dynamicImportSettled();

    expect(loadPostHog).not.toHaveBeenCalled();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("keeps the app running if the SDK cannot be downloaded", async () => {
    loadPostHog.mockImplementationOnce(() => {
      throw new Error("chunk unavailable");
    });
    const { initializeClientObservability, trackEvent } =
      await import("@/lib/observability/client");

    await initializeClientObservability();
    trackEvent("game_joined", { actor_role: "player" });
    await vi.dynamicImportSettled();

    expect(console.error).toHaveBeenCalledOnce();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("disables reporting when initialization fails", async () => {
    posthog.init.mockImplementationOnce(() => {
      throw new Error("storage unavailable");
    });
    const { initializeClientObservability, trackEvent } =
      await import("@/lib/observability/client");

    await initializeClientObservability();
    trackEvent("game_joined", { actor_role: "player" });
    await vi.dynamicImportSettled();
    expect(posthog.init).toHaveBeenCalledOnce();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("does not let capture failures escape into application code", async () => {
    posthog.capture.mockImplementationOnce(() => {
      throw new Error("capture failed");
    });
    const { initializeClientObservability, trackEvent } =
      await import("@/lib/observability/client");
    await initializeClientObservability();

    trackEvent("game_joined", { actor_role: "player" });
    expect(posthog.capture).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("reports errors through the same fail-open boundary", async () => {
    posthog.captureException.mockImplementationOnce(() => {
      throw new Error("capture failed");
    });
    const { captureException, initializeClientObservability } =
      await import("@/lib/observability/client");
    await initializeClientObservability();

    captureException(new Error("application failed"));
    expect(posthog.captureException).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("does not duplicate server exceptions from client error boundaries", async () => {
    const { captureBoundaryException, initializeClientObservability } =
      await import("@/lib/observability/client");
    await initializeClientObservability();
    const serverError = Object.assign(new Error("server render failed"), {
      digest: "123456",
    });

    captureBoundaryException(serverError, "game");

    expect(posthog.captureException).not.toHaveBeenCalled();
  });

  it("captures client exceptions handled by an error boundary", async () => {
    const { captureBoundaryException, initializeClientObservability } =
      await import("@/lib/observability/client");
    await initializeClientObservability();
    const clientError = new Error("client render failed");

    captureBoundaryException(clientError, "application");

    expect(posthog.captureException).toHaveBeenCalledWith(clientError, {
      error_boundary: "application",
    });
  });
});
