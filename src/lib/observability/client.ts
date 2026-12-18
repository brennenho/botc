"use client";

import type { PostHog } from "posthog-js";

import { env } from "@/env";
import { observabilityEnabled } from "@/lib/observability/config";
import type { ProductEvents } from "@/lib/observability/events";

type ErrorContext = Record<string, string | number | boolean>;
type BoundaryError = Error & { digest?: string };

let client: PostHog | undefined;
let initialization: Promise<void> | undefined;

export function initializeClientObservability() {
  if (!observabilityEnabled) return;
  initialization ??= loadPostHog();
  return initialization;
}

async function loadPostHog() {
  try {
    const { default: posthog } = await import("posthog-js");
    posthog.init(env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, {
      api_host: env.NEXT_PUBLIC_POSTHOG_HOST,
      ui_host: "https://us.posthog.com",
      defaults: "2026-06-25",
      capture_exceptions: true,
      disable_session_recording: true,
      persistence: "localStorage",
      respect_dnt: true,
    });
    client = posthog;
  } catch (error) {
    console.error("Unable to initialize client observability.", error);
  }
}

async function runWhenReady(action: (posthog: PostHog) => void) {
  if (!client) await initializeClientObservability();
  if (!client) return;

  try {
    action(client);
  } catch (error) {
    console.error("Unable to send client observability data.", error);
  }
}

export function startStorytellerSessionReplay() {
  // The storyteller may leave the grimoire while the SDK is downloading.
  let active = true;
  void runWhenReady((posthog) => {
    if (active) posthog.startSessionRecording();
  });
  return () => {
    active = false;
    if (client) void runWhenReady((posthog) => posthog.stopSessionRecording());
  };
}

export function trackEvent<Name extends keyof ProductEvents>(
  event: Name,
  properties: ProductEvents[Name],
) {
  void runWhenReady((posthog) => posthog.capture(event, properties));
}

export function captureException(error: unknown, context?: ErrorContext) {
  void runWhenReady((posthog) => posthog.captureException(error, context));
}

export function captureBoundaryException(
  error: BoundaryError,
  boundary: "application" | "game" | "global",
) {
  // A digest identifies a server-rendering exception. The server instrumentation
  // is the canonical capture point and has the original, unredacted stack.
  if (error.digest) return;
  captureException(error, { error_boundary: boundary });
}
