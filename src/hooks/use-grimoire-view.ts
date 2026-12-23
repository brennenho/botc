"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { GamePanelView } from "@/components/storyteller/game-panel";
import type { GrimoirePanel } from "@/components/storyteller/grimoire-side-sheet";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { getAdjacentSeatId } from "@/lib/keyboard-shortcuts";
import type { NightOrderStep } from "@/lib/night-order-state";
import type { ReminderDefinition } from "@/lib/reminders";
import { shouldUseCompactTownLayout } from "@/lib/town-circle-layout";
import {
  dismissStorytellerGuide,
  takeStorytellerGuideOffer,
} from "@/lib/storyteller-guide";

const guideSteps = ["players", "token", "arrange", "info", "game"] as const;
export type GuideStep = (typeof guideSteps)[number];
export type GuideTarget = GuideStep | "history" | "start";

export type PendingReminder = ReminderDefinition & {
  nightStep?: NightOrderStep;
};

type Guide = {
  step: GuideStep;
  previous: GrimoireView;
  referenceOpen: boolean;
};

type GrimoireView = {
  gameView: GamePanelView;
  openPanel: GrimoirePanel;
  selectedSeatId: string | null;
  selectedReminderId: string | null;
  pendingReminder: PendingReminder | null;
};

const board: GrimoireView = {
  gameView: { tab: "night", showStartForm: false },
  openPanel: null,
  selectedSeatId: null,
  selectedReminderId: null,
  pendingReminder: null,
};

export function useGrimoireView(
  pinned: boolean,
  { game, seats, gameTokens }: StorytellerSnapshot,
) {
  const [view, setView] = useState(board);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [compact, setCompact] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { openPanel, selectedSeatId, selectedReminderId, pendingReminder } =
    view;
  const guiding = !!guide;
  const canArrange = !compact && seats.length > 0;
  const guideStep =
    guide?.step === "arrange" && !canArrange ? "token" : guide?.step;
  // Reference can cover the guide's panel without replacing it.
  const activePanel = guide?.referenceOpen ? "script" : openPanel;
  const activeSeatId =
    guide?.referenceOpen || guideStep === "arrange" ? null : selectedSeatId;
  const selectedReminder =
    selectedReminderId === null
      ? null
      : (gameTokens.find(
          (token) =>
            token.tokenType === "reminder" && token.id === selectedReminderId,
        ) ?? null);
  const dockReminder = activePanel === null ? selectedReminder : null;
  const sheetSuspended =
    activePanel === "game" && pendingReminder !== null && !pinned;
  const sheetVisible = activePanel !== null && !sheetSuspended;

  function getGuideTarget(): GuideTarget | null {
    if (activePanel === "script" || pendingReminder || selectedReminder)
      return null;
    if (guideStep === "game" && sheetVisible) {
      if (view.gameView.tab === "history") return "history";
      if (view.gameView.showStartForm && game.phase === "setup") return "start";
    }
    return guideStep ?? null;
  }

  useLayoutEffect(() => {
    if (!guiding) return;
    const shell = triggerRef.current?.closest(".storyteller-shell");
    const workspace = shell?.querySelector(".grimoire-workspace");
    if (!shell || !workspace) return;
    // The arrangement step closes pinned sheets, restoring the full board width.
    const measure = () =>
      setCompact(
        shouldUseCompactTownLayout({
          width: shell.clientWidth,
          height: workspace.clientHeight,
        }),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [guiding]);

  function startGuide(previous: GrimoireView) {
    setGuide({ step: "players", previous, referenceOpen: false });
    setView({ ...board, openPanel: "players" });
  }

  useEffect(() => {
    if (takeStorytellerGuideOffer(game.joinCode)) startGuide(board);
  }, [game.joinCode]);

  function showStep(step: GuideStep, seatId?: string) {
    setGuide({ step, previous: guide?.previous ?? view, referenceOpen: false });
    if (step === "token" || step === "arrange") {
      setView({
        ...board,
        selectedSeatId:
          seatId ?? selectedSeatId ?? getAdjacentSeatId(seats, null, 1),
      });
    } else {
      setView({ ...board, openPanel: step });
    }
  }

  function dismissGuide() {
    if (!guide) return;
    dismissStorytellerGuide();
    const { previous } = guide;
    setGuide(null);
    setView({
      ...previous,
      selectedSeatId: seats.some((seat) => seat.id === previous.selectedSeatId)
        ? previous.selectedSeatId
        : null,
      selectedReminderId: gameTokens.some(
        (token) => token.id === previous.selectedReminderId,
      )
        ? previous.selectedReminderId
        : null,
    });
    if (!previous.openPanel || openPanel)
      requestAnimationFrame(() =>
        triggerRef.current?.focus({ preventScroll: true }),
      );
  }

  function togglePanel(panel: NonNullable<GrimoirePanel>) {
    if (guide && panel === "script") {
      setGuide({ ...guide, referenceOpen: !guide.referenceOpen });
      return;
    }
    if (guide?.referenceOpen && panel === openPanel) {
      closePanel();
      return;
    }
    if (panel === openPanel && !pendingReminder) {
      setView({ ...board, gameView: view.gameView });
      return;
    }
    if (guide && panel !== "script") showStep(panel);
    else setView({ ...board, openPanel: panel });
  }

  function closePanel() {
    if (guide?.referenceOpen) {
      setGuide({ ...guide, referenceOpen: false });
      return;
    }
    setView((current) => ({ ...current, openPanel: null }));
  }

  function selectSeat(seatId: string) {
    if (guide) {
      showStep("token", seatId);
      return;
    }
    setView({
      ...board,
      gameView: view.gameView,
      openPanel: pinned ? openPanel : null,
      selectedSeatId: seatId,
    });
  }

  function selectReminder(tokenId: string) {
    if (guide?.referenceOpen) closePanel();
    setView({
      ...board,
      gameView: view.gameView,
      openPanel: pinned && !pendingReminder ? openPanel : null,
      selectedReminderId: tokenId,
    });
  }

  function toggleSetupReminder(reminder: ReminderDefinition) {
    if (guide?.referenceOpen) closePanel();
    setView({
      ...board,
      pendingReminder: pendingReminder?.key === reminder.key ? null : reminder,
    });
  }

  function clearSelection() {
    if (guide?.referenceOpen) {
      if (!pinned) closePanel();
      return;
    }
    setView({
      ...board,
      gameView: view.gameView,
      openPanel: pinned || pendingReminder ? openPanel : null,
    });
  }

  function dismissLayer() {
    if (guide?.referenceOpen) closePanel();
    else if (pendingReminder) setView({ ...view, pendingReminder: null });
    else if (selectedReminderId) setView({ ...view, selectedReminderId: null });
    else if (selectedSeatId) setView({ ...view, selectedSeatId: null });
    else closePanel();
  }

  return {
    ...view,
    openPanel: activePanel,
    selectedSeatId: activeSeatId,
    hasSelection:
      activeSeatId !== null ||
      selectedReminderId !== null ||
      pendingReminder !== null,
    dockReminder,
    reminderOwner: dockReminder?.seatId
      ? (seats.find((seat) => seat.id === dockReminder.seatId) ?? null)
      : null,
    sheetSuspended,
    sheetVisible,
    keepGameMounted: guideStep === "game" && activePanel === "script",
    guideTarget: getGuideTarget(),
    guideStep,
    guideSteps: guideSteps.filter((step) => step !== "arrange" || canArrange),
    showStep,
    dismissGuide,
    guideButton: {
      triggerRef,
      active: !!guide,
      onToggle: guide ? dismissGuide : () => startGuide(view),
    },
    changeGameView: (gameView: GamePanelView) =>
      setView((current) => ({ ...current, gameView })),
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
    setPendingReminder: (reminder: PendingReminder | null) =>
      setView({ ...view, pendingReminder: reminder }),
  };
}
