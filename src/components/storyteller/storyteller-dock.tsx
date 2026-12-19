"use client";

import { BookOpen, SunMoon, Users, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { GrimoirePanelTabs } from "@/components/grimoire/grimoire-panel-tabs";
import type { GrimoirePanel } from "@/components/storyteller/grimoire-side-sheet";
import { RevealIcon } from "@/components/storyteller/reveal-icon";
import { ReminderIcon } from "@/components/storyteller/reminder-icon";
import { ReminderToken } from "@/components/storyteller/reminder-token";
import { ConfirmRemoveButton } from "@/components/storyteller/remove-player-button";
import { IconButton } from "@/components/ui/icon-button";
import { roleById } from "@/lib/game-data";
import type { GameToken, Seat } from "@/lib/game-data/types";
import type { ReminderDefinition } from "@/lib/reminders";
import { cn } from "@/lib/utils";

export const storytellerPanels = [
  { id: "players", icon: <Users />, label: "Players", shortcut: "P" },
  { id: "game", icon: <SunMoon />, label: "Game", shortcut: "G" },
  { id: "info", icon: <RevealIcon />, label: "Info", shortcut: "I" },
  { id: "script", icon: <BookOpen />, label: "Reference", shortcut: "R" },
] as const;

export function StorytellerDock({
  selectedReminder,
  reminderOwner,
  pendingReminder,
  openPanel,
  sheetVisible,
  onTogglePanel,
  onRemoveSelectedReminder,
  onCloseSelectedReminder,
  onCancelReminderPlacement,
}: {
  selectedReminder: GameToken | null;
  reminderOwner: Seat | null;
  pendingReminder: ReminderDefinition | null;
  openPanel: GrimoirePanel;
  sheetVisible: boolean;
  onTogglePanel: (panel: NonNullable<GrimoirePanel>) => void;
  onRemoveSelectedReminder: (tokenId: string) => void;
  onCloseSelectedReminder: () => void;
  onCancelReminderPlacement: () => void;
}) {
  const placementDockRef = useRef<HTMLElement>(null);
  const pendingReminderKey = pendingReminder?.key;

  useLayoutEffect(() => {
    if (!pendingReminderKey) return;
    placementDockRef.current?.focus({ preventScroll: true });
  }, [pendingReminderKey]);

  const panelTabs = (
    <GrimoirePanelTabs
      sheetOpen={sheetVisible}
      tabs={storytellerPanels.map((panel) => ({
        ...panel,
        active: openPanel === panel.id,
        onClick: () => onTogglePanel(panel.id),
      }))}
    />
  );

  if (pendingReminder) {
    return (
      <>
        {panelTabs}
        <section
          ref={placementDockRef}
          className={cn(
            "storyteller-context-drawer reminder-placement-dock",
            sheetVisible && "is-sheet-adjacent",
          )}
          aria-label={`Place ${pendingReminder.label}`}
          aria-live="polite"
          tabIndex={-1}
        >
          <div className="storyteller-dock player-dock" role="toolbar">
            <span className="reminder-placement-icon">
              <ReminderIcon />
            </span>
            <div className="player-inspector-identity">
              <strong>Place {pendingReminder.label}</strong>
              <span>Select a Player Token · {pendingReminder.sourceName}</span>
            </div>
            <IconButton
              label="Cancel Reminder Placement"
              variant="quiet"
              tooltipSide="top"
              onClick={onCancelReminderPlacement}
            >
              <X className="size-4" />
            </IconButton>
          </div>
        </section>
      </>
    );
  }

  if (selectedReminder) {
    const selectedRole = selectedReminder.roleId
      ? roleById.get(selectedReminder.roleId)
      : null;
    return (
      <>
        {panelTabs}
        <section
          className="storyteller-context-drawer reminder-inspector-dock"
          aria-label={`${selectedReminder.label} reminder controls`}
        >
          <div className="storyteller-dock player-dock" role="toolbar">
            <ReminderToken
              label={selectedReminder.label}
              roleId={selectedReminder.roleId}
              size="tray"
              selected
            />
            <div className="player-inspector-identity">
              <strong>{selectedReminder.label}</strong>
              <span>
                {selectedRole?.name ?? "General"}
                {reminderOwner ? ` · ${reminderOwner.playerName}` : ""}
              </span>
            </div>
            <ConfirmRemoveButton
              itemLabel={`${selectedReminder.label} Reminder`}
              idleLabel="Remove Reminder"
              onRemove={() => onRemoveSelectedReminder(selectedReminder.id)}
            />
            <IconButton
              label="Close Reminder Controls"
              variant="quiet"
              tooltip={false}
              onClick={onCloseSelectedReminder}
            >
              <X className="size-4" />
            </IconButton>
          </div>
        </section>
      </>
    );
  }

  return panelTabs;
}
