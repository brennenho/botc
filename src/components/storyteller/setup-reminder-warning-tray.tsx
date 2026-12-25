"use client";

import { ChevronRight } from "lucide-react";
import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";

import { ReminderTokenAction } from "@/components/storyteller/reminder-token-action";
import { Tooltip } from "@/components/ui/tooltip";
import { roleById } from "@/lib/game-data";
import type { SetupReminderWarning } from "@/lib/game-data/types";
import {
  getReminderDefinition,
  type ReminderDefinition,
} from "@/lib/reminders";

export function SetupReminderWarningTray({
  warnings,
  pendingReminderKey,
  onSelectReminder,
}: {
  warnings: SetupReminderWarning[];
  pendingReminderKey: string | null;
  onSelectReminder: (definition: ReminderDefinition) => void;
}) {
  // Only animate a deliberate toggle, never a change in available space.
  const [compact, setCompact] = useState<"auto" | "toggled">();
  const [compactOpen, setCompactOpen] = useState(false);
  const tokenGridId = useId();
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const restoreFocusKeyRef = useRef<string | null>(null);
  const previousPendingKeyRef = useRef<string | null>(null);
  const items = warnings.flatMap((warning) => {
    const role = roleById.get(warning.roleId);
    if (!role) return [];

    return warning.missing.map(({ label, count }) => ({
      count,
      definition: getReminderDefinition(role, label),
    }));
  });
  const totalMissing = items.reduce((total, item) => total + item.count, 0);
  const compactVisible = compactOpen && pendingReminderKey === null;

  // The tray reserves the space beside the bluffs, even while the picker is open.
  // The grid keeps its natural width, including any second row.
  const observeReminderFit = useCallback((grid: HTMLDivElement | null) => {
    const tray = grid?.closest("aside");
    if (!grid || !tray || typeof ResizeObserver === "undefined") return;

    const update = () => {
      if (tray.hidden) return;
      const overflows = grid.offsetWidth > tray.clientWidth;
      setCompact((mode) => (overflows ? (mode ?? "auto") : undefined));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(tray);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const previousPendingKey = previousPendingKeyRef.current;
    previousPendingKeyRef.current = pendingReminderKey;

    if (previousPendingKey === null || pendingReminderKey !== null) return;

    const restoreFocusKey = restoreFocusKeyRef.current;
    restoreFocusKeyRef.current = null;
    if (!restoreFocusKey) return;

    triggerRefs.current.get(restoreFocusKey)?.focus({ preventScroll: true });
  }, [pendingReminderKey]);

  return (
    <aside
      className="board-setup-warning"
      hidden={pendingReminderKey !== null}
      aria-label="Missing setup reminders"
      data-compact={compact}
      data-compact-open={compactOpen ? "" : undefined}
    >
      <header className="board-token-heading">To place</header>
      <button
        type="button"
        className="board-setup-warning-summary"
        aria-label={`Missing reminders ${totalMissing}`}
        aria-expanded={compactVisible}
        aria-controls={tokenGridId}
        onClick={() => {
          setCompact("toggled");
          setCompactOpen((open) => !open);
        }}
      >
        <strong>{totalMissing}</strong>
        <ChevronRight className="size-4" aria-hidden="true" />
      </button>

      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {totalMissing} setup {totalMissing === 1 ? "reminder" : "reminders"}{" "}
        missing.
      </p>

      <div
        id={tokenGridId}
        className="board-setup-warning-scroll"
        inert={!!compact && !compactOpen}
        onFocus={({ target }) => {
          if (target.matches(":focus-visible")) {
            target.scrollIntoView?.({ block: "nearest", inline: "nearest" });
          }
        }}
      >
        <div className="board-setup-warning-tokens" ref={observeReminderFit}>
          {items.map(({ count, definition }) => {
            const active = pendingReminderKey === definition.key;
            const missingLabel = `${count} ${count === 1 ? "copy" : "copies"} missing`;

            return (
              <Tooltip
                key={definition.key}
                content={`${definition.sourceName}: ${definition.label}`}
              >
                <ReminderTokenAction
                  ref={(node) => {
                    if (node) triggerRefs.current.set(definition.key, node);
                    else triggerRefs.current.delete(definition.key);
                  }}
                  className="board-setup-warning-token"
                  actionLabel={`Place ${definition.label} reminder from ${definition.sourceName}; ${missingLabel}`}
                  reminderLabel={definition.label}
                  roleId={definition.roleId}
                  tokenSize="tray"
                  count={count}
                  selected={active}
                  caption={definition.label}
                  onClick={() => {
                    restoreFocusKeyRef.current = definition.key;
                    onSelectReminder(definition);
                  }}
                />
              </Tooltip>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
