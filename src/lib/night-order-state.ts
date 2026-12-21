import type { GameToken } from "@/lib/game-data/types";
import { getReminderKey } from "@/lib/reminders";

const nightOrderNights = ["first", "other"] as const;
const nightOrderScopes = ["alive", "all"] as const;

type NightOrderNight = (typeof nightOrderNights)[number];
type NightOrderScope = (typeof nightOrderScopes)[number];
type NightOrderViewKey =
  `${number | "setup"}:${NightOrderNight}:${NightOrderScope}`;

export type NightOrderStep = {
  viewKey: NightOrderViewKey;
  entryKey: string;
};

export type ReminderTarget = { seatId: string; reminderKey: string };
type PendingNightReminder = NightOrderStep & ReminderTarget;

export type NightOrderState = {
  trackedNight?: number;
  night: NightOrderNight;
  scope: NightOrderScope;
  smallGameEvilInfo?: boolean;
  completed: Partial<Record<NightOrderViewKey, string[]>>;
  pendingReminders?: PendingNightReminder[];
};

export function createDefaultNightOrderState(): NightOrderState {
  return {
    night: "first",
    scope: "alive",
    completed: {},
  };
}

export function getNightOrderViewKey(
  night: NightOrderNight,
  scope: NightOrderScope,
  trackedNight?: number,
): NightOrderViewKey {
  return `${trackedNight ?? "setup"}:${night}:${scope}`;
}

export function setNightOrderStepComplete(
  state: NightOrderState,
  { viewKey, entryKey }: NightOrderStep,
  complete: boolean,
  target?: ReminderTarget,
): NightOrderState {
  const entries = state.completed[viewKey] ?? [];
  const pending = state.pendingReminders ?? [];
  const remaining = pending.filter(
    (step) => step.viewKey !== viewKey || step.entryKey !== entryKey,
  );
  // A later placement can replace a pending check, never a manual one.
  if (
    entries.includes(entryKey) === complete &&
    remaining.length === pending.length
  )
    return state;
  if (target && complete) remaining.push({ viewKey, entryKey, ...target });
  return {
    ...state,
    pendingReminders: remaining.length ? remaining : undefined,
    completed: {
      ...state.completed,
      [viewKey]: complete
        ? [...new Set([...entries, entryKey])]
        : entries.filter((key) => key !== entryKey),
    },
  };
}

// Only confirm automatic checks once. Moving a reminder later must not
// change the checklist for an already completed night.
export function settleNightReminders(
  state: NightOrderState,
  tokens: readonly GameToken[],
): NightOrderState {
  if (!state.pendingReminders) return state;
  const { pendingReminders, ...settled } = state;
  return pendingReminders.reduce<NightOrderState>((next, step) => {
    const placed = tokens.some(
      (token) =>
        token.tokenType === "reminder" &&
        token.seatId === step.seatId &&
        getReminderKey(token) === step.reminderKey,
    );
    return placed ? next : setNightOrderStepComplete(next, step, false);
  }, settled);
}

export function checklistForNight(
  state: NightOrderState,
  nightNumber?: number,
): NightOrderState {
  if (state.trackedNight === nightNumber) return state;
  return {
    ...state,
    trackedNight: nightNumber,
    night: (nightNumber ?? 1) === 1 ? "first" : "other",
  };
}

export function normalizeNightOrderState(value: unknown): NightOrderState {
  const fallback = createDefaultNightOrderState();
  if (!value || typeof value !== "object") return fallback;

  const candidate = value as {
    trackedNight?: unknown;
    night?: unknown;
    scope?: unknown;
    smallGameEvilInfo?: unknown;
    completed?: unknown;
    pendingReminders?: unknown;
  };
  const completedSource =
    candidate.completed && typeof candidate.completed === "object"
      ? (candidate.completed as Record<string, unknown>)
      : {};
  const trackedNight =
    typeof candidate.trackedNight === "number" &&
    Number.isInteger(candidate.trackedNight) &&
    candidate.trackedNight > 0
      ? candidate.trackedNight
      : undefined;
  const completed = Object.fromEntries(
    Object.entries(completedSource).flatMap(([storedKey, entries]) => {
      const match = /^(?:(setup|[1-9]\d*):)?(first|other):(alive|all)$/.exec(
        storedKey,
      );
      if (
        !match ||
        !Array.isArray(entries) ||
        !entries.every((entry) => typeof entry === "string")
      )
        return [];
      // Older checklists only included the sheet and scope in their key.
      const key = match[1]
        ? storedKey
        : `${trackedNight ?? "setup"}:${storedKey}`;
      return [[key, [...new Set(entries)]]];
    }),
  );

  const pendingReminders = Array.isArray(candidate.pendingReminders)
    ? candidate.pendingReminders.filter(
        (
          step: Partial<PendingNightReminder> | null,
        ): step is PendingNightReminder =>
          typeof step?.viewKey === "string" &&
          typeof step.entryKey === "string" &&
          typeof step.seatId === "string" &&
          typeof step.reminderKey === "string" &&
          Array.isArray(completed[step.viewKey]) &&
          completed[step.viewKey]!.includes(step.entryKey),
      )
    : [];
  return {
    night: nightOrderNights.includes(candidate.night as NightOrderNight)
      ? (candidate.night as NightOrderNight)
      : fallback.night,
    scope: nightOrderScopes.includes(candidate.scope as NightOrderScope)
      ? (candidate.scope as NightOrderScope)
      : fallback.scope,
    completed,
    ...(pendingReminders.length > 0 && { pendingReminders }),
    ...(trackedNight !== undefined && { trackedNight }),
    ...(candidate.smallGameEvilInfo === true && { smallGameEvilInfo: true }),
  };
}
