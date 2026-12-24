"use client";

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Check, Moon, Plus, Sun, X } from "lucide-react";

import { InformationTokenIcon } from "@/components/storyteller/information-token-icon";
import { ReminderIcon } from "@/components/storyteller/reminder-icon";
import { RevealIcon } from "@/components/storyteller/reveal-icon";
import { TokenIcon } from "@/components/storyteller/token-icon";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import type { PendingReminder } from "@/hooks/use-grimoire-view";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import {
  getNightOrderEntries,
  isTravellerRole,
  type GameScript,
  type NightOrderEntry,
} from "@/lib/game-data";
import type { GameToken, Seat } from "@/lib/game-data/types";
import {
  getNightOrderViewKey,
  setNightOrderStepComplete,
  type NightOrderState,
  type NightOrderStep,
} from "@/lib/night-order-state";
import { cn } from "@/lib/utils";
import { getReminderDefinition } from "@/lib/reminders";
import {
  canShowPlayerReveal,
  getNightRevealActions,
  type NightRevealAction,
} from "@/lib/player-reveal";

type DisplayEntry = NightOrderEntry & { key: string; playerName?: string };

export function NightOrderPanel({
  shortcutsEnabled,
  editionId,
  seats,
  gameTokens,
  state,
  scrollTopRef,
  pendingReminder,
  onStateChange,
  onPlaceReminder,
  onCancelReminderPlacement,
  onReveal,
}: {
  shortcutsEnabled: boolean;
  editionId: GameScript;
  seats: Seat[];
  gameTokens: GameToken[];
  state: NightOrderState;
  scrollTopRef?: RefObject<number>;
  pendingReminder: PendingReminder | null;
  onStateChange: (state: NightOrderState) => void;
  onPlaceReminder: (reminder: PendingReminder) => void;
  onCancelReminderPlacement: () => void;
  onReveal: (action: NightRevealAction, step: NightOrderStep) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const placementOriginRef = useRef<HTMLButtonElement | null>(null);
  const previousPendingReminderKeyRef = useRef<string | null>(null);
  const pendingReminderKey = pendingReminder?.key ?? null;
  const { night, scope } = state;
  const viewKey = getNightOrderViewKey(night, scope, state.trackedNight);
  const completed = useMemo(
    () => new Set(state.completed[viewKey] ?? []),
    [state.completed, viewKey],
  );

  useLayoutEffect(() => {
    if (listRef.current && scrollTopRef) {
      listRef.current.scrollTop = scrollTopRef.current;
    }
  }, [scrollTopRef]);

  useLayoutEffect(() => {
    const previousPendingReminderKey = previousPendingReminderKeyRef.current;
    previousPendingReminderKeyRef.current = pendingReminderKey;

    if (!previousPendingReminderKey || pendingReminderKey) return;

    const placementOrigin = placementOriginRef.current;
    placementOriginRef.current = null;
    if (shortcutsEnabled) placementOrigin?.focus({ preventScroll: true });
  }, [pendingReminderKey, shortcutsEnabled]);

  useKeyboardShortcuts(
    [
      {
        id: "show-first-night",
        key: "1",
        onTrigger: () => onStateChange({ ...state, night: "first" }),
      },
      {
        id: "show-other-nights",
        key: "2",
        onTrigger: () => onStateChange({ ...state, night: "other" }),
      },
      {
        id: "show-living-characters",
        key: "l",
        onTrigger: () => onStateChange({ ...state, scope: "alive" }),
      },
      {
        id: "show-all-characters",
        key: "a",
        onTrigger: () => onStateChange({ ...state, scope: "all" }),
      },
    ],
    shortcutsEnabled,
  );

  const order = useMemo(
    () =>
      getNightOrderEntries(
        editionId,
        night,
        seats.flatMap((seat) =>
          seat.roleId && isTravellerRole(seat.roleId) ? [seat.roleId] : [],
        ),
      ),
    [editionId, night, seats],
  );
  const smallGameInfo =
    night === "first" &&
    seats.filter((seat) => !isTravellerRole(seat.roleId)).length < 7 &&
    order.some((entry) => isEvilInfo(entry.id));
  const entries = useMemo(() => {
    const visibleOrder =
      smallGameInfo && !state.smallGameEvilInfo
        ? order.filter((entry) => !isEvilInfo(entry.id))
        : order;
    if (scope === "all") {
      return visibleOrder.map((entry): DisplayEntry => ({
        ...entry,
        key: entry.id,
      }));
    }

    return visibleOrder.flatMap((entry): DisplayEntry[] => {
      if (entry.system) return [{ ...entry, key: entry.id }];
      const matchingSeats = seats.filter(
        (seat) => seat.alive && seat.roleId === entry.role?.id,
      );
      return matchingSeats.map((seat) => ({
        ...entry,
        key: `${entry.id}-${seat.id}`,
        playerName: seat.playerName,
      }));
    });
  }, [order, scope, seats, smallGameInfo, state.smallGameEvilInfo]);

  const nextEntry = entries.find((entry) => !completed.has(entry.key));

  return (
    <>
      <div className="night-controls">
        <SegmentedControl
          value={night}
          label="Night"
          className="flex-1"
          options={[
            { value: "first", label: "First Night" },
            { value: "other", label: "Other Nights" },
          ]}
          onChange={(value) => onStateChange({ ...state, night: value })}
        />
        <SegmentedControl
          value={scope}
          label="Characters Shown"
          className="flex-1"
          options={[
            { value: "alive", label: "Alive" },
            { value: "all", label: "All" },
          ]}
          onChange={(value) => onStateChange({ ...state, scope: value })}
        />
      </div>

      {smallGameInfo && (
        <label className="flex items-center justify-between gap-3 border-b border-black/10 px-4 py-2 text-sm">
          <span>
            Minion and Demon info{" "}
            <small className="block text-xs text-[var(--ink-muted)]">
              Enable if the Toymaker or another rule grants starting info.
            </small>
          </span>
          <Switch
            aria-label="Minion and Demon info"
            checked={state.smallGameEvilInfo === true}
            onCheckedChange={(checked) =>
              onStateChange({ ...state, smallGameEvilInfo: checked })
            }
          />
        </label>
      )}
      <div
        className="night-order-list"
        ref={listRef}
        onScroll={(event) => {
          if (scrollTopRef)
            scrollTopRef.current = event.currentTarget.scrollTop;
        }}
      >
        {entries.map((entry, index) => {
          const step = { viewKey, entryKey: entry.key };
          const done = completed.has(entry.key);
          const revealActions = getNightRevealActions(entry);
          return (
            <div
              key={entry.key}
              className={cn("night-order-row", done && "is-complete")}
            >
              <button
                type="button"
                className="night-order-row-main"
                aria-pressed={done}
                onClick={() =>
                  onStateChange(setNightOrderStepComplete(state, step, !done))
                }
              >
                {/* Reset the check and token on view changes without replacing the focused button. */}
                <span
                  className="night-order-index"
                  data-guide-target={entry === nextEntry ? "game" : undefined}
                >
                  {!done && index + 1}
                  <Check
                    key={viewKey}
                    className="size-3.5"
                    aria-hidden="true"
                  />
                </span>
                <TokenIcon
                  key={viewKey}
                  role={entry.role}
                  className={cn(
                    isEvilInfo(entry.id) && "night-order-information-token",
                  )}
                >
                  <NightOrderSystemIcon entryId={entry.id} />
                </TokenIcon>
                <span className="night-order-copy">
                  <span className="night-order-title">
                    {entry.name}{" "}
                    {entry.playerName && (
                      <small className="night-order-player">
                        {entry.playerName}
                      </small>
                    )}
                  </span>
                  <span className="night-order-description">
                    <FormattedNightText text={entry.reminder} />
                  </span>
                </span>
              </button>
              {entry.role && entry.reminderActions.length > 0 && (
                <div className="night-reminder-actions">
                  {entry.reminderActions.map((action) => {
                    const active =
                      pendingReminder?.nightStep?.viewKey === viewKey &&
                      pendingReminder.nightStep.entryKey === entry.key &&
                      pendingReminder.label === action.label;
                    const placedCount = gameTokens.filter(
                      (token) =>
                        token.tokenType === "reminder" &&
                        token.roleId === entry.role?.id &&
                        token.label === action.label,
                    ).length;
                    return (
                      <button
                        key={`${entry.key}-${action.label}`}
                        type="button"
                        className={cn(active && "is-active")}
                        aria-pressed={active}
                        onClick={(event) => {
                          placementOriginRef.current = event.currentTarget;
                          if (active) {
                            onCancelReminderPlacement();
                            return;
                          }
                          onPlaceReminder({
                            ...getReminderDefinition(entry.role, action.label),
                            nightStep: step,
                          });
                        }}
                      >
                        <span className="night-reminder-action-icon">
                          <ReminderIcon />
                          {placedCount > 0 && (
                            <small aria-hidden="true">{placedCount}</small>
                          )}
                        </span>
                        <span className="night-reminder-action-copy">
                          {action.instruction}
                        </span>
                        <span className="night-reminder-action-meta">
                          {active ? <X /> : <Plus />}
                          <strong>{active ? "Cancel" : "Place"}</strong>
                          {placedCount > 0 && (
                            <span className="sr-only">
                              ({placedCount} placed)
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {revealActions.length > 0 && (
                <div className="night-reveal-actions">
                  {revealActions.map((action) => {
                    const disabled =
                      action.kind === "reveal" &&
                      !canShowPlayerReveal(action.reveal, gameTokens);

                    return (
                      <button
                        key={`${entry.key}-${action.id}`}
                        type="button"
                        disabled={disabled}
                        onClick={() => onReveal(action, step)}
                      >
                        <span className="night-reveal-action-icon">
                          <RevealIcon />
                        </span>
                        <span className="night-reveal-action-copy">
                          {action.label}
                        </span>
                        <span className="night-reveal-action-meta">
                          <strong>Show</strong>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {entries.length === 0 && (
          <div className="night-empty">
            <Moon className="mx-auto mb-3 size-5 text-black/30" />
            <p>No living characters act this night.</p>
          </div>
        )}
      </div>
    </>
  );
}

function isEvilInfo(id: string) {
  return id === "minioninfo" || id === "demoninfo";
}

function NightOrderSystemIcon({ entryId }: { entryId: string }) {
  if (entryId === "minioninfo") {
    return <InformationTokenIcon type="minions" />;
  }
  if (entryId === "demoninfo") {
    return <InformationTokenIcon type="demon" />;
  }
  return entryId === "dawn" ? <Sun /> : <Moon />;
}

function FormattedNightText({ text }: { text: string }) {
  return text.split(/(\*[^*]+\*)/g).map((part, index) =>
    part.startsWith("*") && part.endsWith("*") ? (
      <strong key={`${part}-${index}`} className="night-info-token">
        {part.slice(1, -1)}
      </strong>
    ) : (
      part
    ),
  );
}
