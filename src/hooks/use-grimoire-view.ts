"use client";

import { useState } from "react";

import type { GrimoirePanel } from "@/components/storyteller/grimoire-side-sheet";
import type { ReminderDefinition } from "@/lib/reminders";

type GrimoireView = {
  openPanel: GrimoirePanel;
  selectedSeatId: string | null;
  selectedReminderId: string | null;
  pendingReminder: ReminderDefinition | null;
};

const board: GrimoireView = {
  openPanel: null,
  selectedSeatId: null,
  selectedReminderId: null,
  pendingReminder: null,
};

export function useGrimoireView(pinned: boolean) {
  const [view, setView] = useState(board);
  const { openPanel, selectedSeatId, selectedReminderId, pendingReminder } =
    view;

  function togglePanel(panel: NonNullable<GrimoirePanel>) {
    if (panel === openPanel && !pendingReminder) {
      setView(board);
      return;
    }
    setView({ ...board, openPanel: panel });
  }

  function closePanel() {
    setView((current) => ({ ...current, openPanel: null }));
  }

  function selectSeat(seatId: string) {
    setView({
      ...board,
      openPanel: pinned ? openPanel : null,
      selectedSeatId: seatId,
    });
  }

  function selectReminder(tokenId: string) {
    setView({
      ...board,
      openPanel: pinned && !pendingReminder ? openPanel : null,
      selectedReminderId: tokenId,
    });
  }

  function toggleSetupReminder(reminder: ReminderDefinition) {
    setView({
      ...board,
      pendingReminder: pendingReminder?.key === reminder.key ? null : reminder,
    });
  }

  function clearSelection() {
    setView({
      ...board,
      openPanel: pinned || pendingReminder ? openPanel : null,
    });
  }

  function dismissLayer() {
    if (pendingReminder) setView({ ...view, pendingReminder: null });
    else if (selectedReminderId) setView({ ...view, selectedReminderId: null });
    else if (selectedSeatId) setView({ ...view, selectedSeatId: null });
    else closePanel();
  }

  return {
    ...view,
    togglePanel,
    closePanel,
    selectSeat,
    selectReminder,
    toggleSetupReminder,
    clearSelection,
    dismissLayer,
    reset: () => setView(board),
    clearSeat: () => setView({ ...view, selectedSeatId: null }),
    clearReminder: () => setView({ ...view, selectedReminderId: null }),
    setPendingReminder: (reminder: ReminderDefinition | null) =>
      setView({ ...view, pendingReminder: reminder }),
  };
}
