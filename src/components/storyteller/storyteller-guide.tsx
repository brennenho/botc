"use client";

import { ArrowRight, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";

import type { GamePanelView } from "@/components/storyteller/game-panel";
import { Button } from "@/components/ui/button";
import { guideSteps, type GuideStep } from "@/hooks/use-grimoire-view";
import { useGuidePlacement } from "@/hooks/use-guide-placement";
import type { GamePhase, Seat } from "@/lib/game-data/types";
import { nextPhase, phaseLabel } from "@/lib/game-phase";
import { isEditableKeyboardShortcutTarget } from "@/lib/keyboard-shortcuts";

type GuideTarget = GuideStep | "history" | "start";

export function getGuideTarget(
  step: GuideStep,
  view: GamePanelView | null,
  game: GamePhase,
): GuideTarget {
  if (!view || step !== "game") return step;
  if (view.tab === "history") return "history";
  if (view.showStartForm && game.phase === "setup") return "start";
  return "game";
}

function useGuideScroll(
  target: GuideTarget,
  panelOpen: boolean,
  seatId: string | null,
) {
  useLayoutEffect(() => {
    const root = document.querySelector(
      target === "token" ? ".player-context-menu" : ".side-sheet",
    );
    if (!root) return;

    const reveal = () =>
      root
        .querySelector(`[data-guide-target="${target}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const resize = new ResizeObserver(reveal);
    resize.observe(root);

    // A new assignment or checklist tick can move the highlight inside the same sheet.
    const changes = new MutationObserver(reveal);
    changes.observe(root, {
      subtree: true,
      attributeFilter: ["data-guide-target"],
    });

    return () => {
      resize.disconnect();
      changes.disconnect();
    };
  }, [target, panelOpen, seatId]);
}

function playerControlsHint(player?: Seat) {
  if (!player)
    return (
      <>
        Select a player’s token to add <strong>reminders</strong> or change
        their status and alignment.
      </>
    );
  if (player.alive)
    return (
      <>
        Add <strong>reminders</strong> or change alignment here. Mark this
        player <strong>Dead</strong> to track their ghost vote.
      </>
    );
  if (player.ghostVoteAvailable)
    return (
      <>
        Once this player casts their ghost vote, set <strong>Ghost Vote</strong>{" "}
        to <strong>Used</strong>.
      </>
    );
  return (
    <>
      This player has used their ghost vote. Select <strong>Available</strong>{" "}
      if you marked it by mistake.
    </>
  );
}

function rosterHint(seats: Seat[]) {
  if (!seats.length)
    return (
      <>
        Choose <strong>Add Player</strong> to create the first seat. You can
        edit the name directly.
      </>
    );
  if (seats.every((seat) => seat.roleId))
    return "Select a character to manually reassign.";
  return (
    <>
      Use <strong>Assign</strong> to manually assign specific characters or{" "}
      <strong>Distribute Roles</strong> to deal at random.
    </>
  );
}

function guideContent(
  target: GuideTarget,
  game: GamePhase,
  seats: Seat[],
  panelOpen: boolean,
  player?: Seat,
) {
  switch (target) {
    case "players":
      return {
        title: "Assign characters",
        body: panelOpen ? (
          rosterHint(seats)
        ) : (
          <>
            Open <strong>Players</strong> to add players and assign characters.
          </>
        ),
      };
    case "token":
      return {
        title: "Track a player",
        body: seats.length ? (
          <>
            {playerControlsHint(player)}
            <span className="guide-drag-hint">
              <strong>Drag player tokens</strong> around the town circle to
              match the seating order. <strong>Drag a reminder</strong> from the
              board onto another player’s token to move it.
            </span>
          </>
        ) : (
          <>
            Add a player in <strong>Players</strong>, then select their token to
            manage reminders and status.
          </>
        ),
      };
    case "info":
      return {
        title: "Share information in person",
        body: !panelOpen ? (
          <>
            Open <strong>Info</strong> to show a player a private message.
          </>
        ) : (
          <>
            Choose what to share, then show your screen to one player.{" "}
            <strong>You Are</strong> displays a character without changing their
            role.
          </>
        ),
      };
    case "history":
      return {
        title: "Review game history",
        body: (
          <>
            Check past assignments, reminders and deaths. Select{" "}
            <strong>Night order</strong> to return to the checklist.
          </>
        ),
      };
    case "start":
      return {
        title: "Start mid-game",
        body: (
          <>
            Choose <strong>Day</strong> or <strong>Night</strong>, enter the
            number, then select <strong>Start tracking</strong>.
          </>
        ),
      };
    case "game": {
      if (!panelOpen)
        return {
          title: "Follow the night order",
          body: (
            <>
              Open <strong>Game</strong> to follow the night order or review
              game history.
            </>
          ),
        };
      const advance = <strong>Begin {phaseLabel(nextPhase(game))}</strong>;
      return {
        title:
          game.phase === "setup"
            ? "Run the first night"
            : "Follow the night order",
        body:
          game.phase === "night" ? (
            <>
              Check off each entry as you wake players. At dawn, select{" "}
              {advance}.
            </>
          ) : (
            <>
              Select {advance}, then check off each entry in{" "}
              <strong>Night order</strong> as you wake players.
            </>
          ),
      };
    }
  }
}

export function StorytellerGuide({
  target,
  game,
  seats,
  panelOpen,
  pinned,
  selectedSeatId,
  onStep,
  onDismiss,
}: {
  target: GuideTarget;
  game: GamePhase;
  seats: Seat[];
  panelOpen: boolean;
  pinned: boolean;
  selectedSeatId: string | null;
  onStep: (step: GuideStep) => void;
  onDismiss: () => void;
}) {
  const step = target === "history" || target === "start" ? "game" : target;
  const index = guideSteps.indexOf(step);
  const player = seats.find((seat) => seat.id === selectedSeatId);
  const { title, body } = guideContent(target, game, seats, panelOpen, player);
  const previous = guideSteps[index - 1];
  const next = guideSteps[index + 1];
  const headingRef = useRef<HTMLHeadingElement>(null);
  useGuideScroll(target, panelOpen, selectedSeatId);
  const cardRef = useGuidePlacement(step, selectedSeatId, panelOpen, pinned);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      // A newly opened picker can still have focus on the page in WebKit.
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        isEditableKeyboardShortcutTarget(event.target) ||
        document.querySelector(
          "[data-keyboard-shortcuts-modal], .grimoire-board[data-dragging]",
        )
      )
        return;
      event.preventDefault();
      onDismiss();
    }
    window.addEventListener("keydown", handleEscape, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleEscape, { capture: true });
  }, [onDismiss]);

  useLayoutEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  return (
    <dialog
      open
      ref={cardRef}
      className="storyteller-guide"
      aria-labelledby="guide-title"
      aria-describedby="guide-description"
    >
      <div className="guide-content">
        <header>
          <h2
            ref={headingRef}
            id="guide-title"
            tabIndex={-1}
            aria-describedby="guide-progress guide-description"
          >
            {title}
          </h2>
          <Button
            size="icon"
            variant="quiet"
            aria-label="Skip guide"
            title="Skip guide"
            onClick={onDismiss}
            className="guide-close"
          >
            <X aria-hidden="true" size={17} />
          </Button>
        </header>
        <p id="guide-description" aria-live="polite">
          {body}
        </p>
        <footer>
          <span id="guide-progress">
            <span className="sr-only">Step </span>
            {index + 1} of {guideSteps.length}
          </span>
          {previous && (
            <Button
              variant="quiet"
              size="sm"
              className="guide-back"
              onClick={() => onStep(previous)}
            >
              Back
            </Button>
          )}
          <Button
            size="sm"
            className="guide-next"
            onClick={() => (next ? onStep(next) : onDismiss())}
          >
            {next ? (
              <>
                <span>Next</span> <ArrowRight aria-hidden="true" size={14} />
              </>
            ) : (
              "Finish guide"
            )}
          </Button>
        </footer>
      </div>
    </dialog>
  );
}
