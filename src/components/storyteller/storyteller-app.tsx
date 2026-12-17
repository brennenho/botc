"use client";

import { RotateCcw } from "lucide-react";
import { useLayoutEffect, useMemo, useState } from "react";

import type { CharacterReferenceView } from "@/components/character-sheet/character-reference";
import { DemonBluffRack } from "@/components/storyteller/demon-bluff-rack";
import { GrimoireBoard } from "@/components/storyteller/grimoire-board";
import { GrimoireSideSheet } from "@/components/storyteller/grimoire-side-sheet";
import { GrimoireToolbar } from "@/components/grimoire/grimoire-toolbar";
import { PlayerRevealScreen } from "@/components/storyteller/player-reveal-screen";
import { CharacterSelectionDialog } from "@/components/storyteller/character-selection-dialog";
import { SetupReminderWarningTray } from "@/components/storyteller/setup-reminder-warning-tray";
import {
  StorytellerGuide,
  getGuideTarget,
} from "@/components/storyteller/storyteller-guide";
import { StorytellerSyncBanner } from "@/components/storyteller/storyteller-sync-banner";
import { StorytellerDock } from "@/components/storyteller/storyteller-dock";
import { PageError } from "@/components/ui/page-error";
import { useGamePresence } from "@/hooks/use-game-presence";
import { useGrimoireActions } from "@/hooks/use-grimoire-actions";
import { useGrimoireView } from "@/hooks/use-grimoire-view";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { usePersistedGrimoireSheetPin } from "@/hooks/use-persisted-grimoire-sheet-pin";
import { usePersistedNightOrderState } from "@/hooks/use-persisted-night-order-state";
import { useStorytellerGame } from "@/hooks/use-storyteller-game";
import { isTerminalGameError } from "@/lib/app-error";
import { getSetupReminderWarnings } from "@/lib/game-data";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { getAdjacentSeatId } from "@/lib/keyboard-shortcuts";
import {
  setNightOrderStepComplete,
  type NightOrderStep,
} from "@/lib/night-order-state";
import { startStorytellerSessionReplay } from "@/lib/observability/client";
import { cn } from "@/lib/utils";
import {
  canShowPlayerReveal,
  type NightRevealAction,
  type PlayerReveal,
} from "@/lib/player-reveal";

type PickerTarget =
  | { type: "seat"; seatId: string }
  | { type: "bluff"; slot: number }
  | { type: "reveal"; heading: string; nightStep?: NightOrderStep }
  | null;

type ActiveReveal = {
  reveal: PlayerReveal;
  nightStep?: NightOrderStep;
};

const residentTeams = ["townsfolk", "outsider", "minion", "demon"] as const;
const assignableTeams = [...residentTeams, "traveller"] as const;

export function StorytellerApp({
  initialSnapshot,
}: {
  initialSnapshot: StorytellerSnapshot;
}) {
  const game = useStorytellerGame(initialSnapshot);
  const { snapshot, refreshError, saveState, commit } = game;
  const gameCode = snapshot.game.joinCode;
  const gameUnavailable = isTerminalGameError(refreshError);
  useLayoutEffect(() => {
    if (!gameUnavailable) return startStorytellerSessionReplay();
  }, [gameUnavailable]);

  const presence = useGamePresence(gameCode);
  const [referenceView, setReferenceView] =
    useState<CharacterReferenceView>("script");
  const [sheetPinned, setSheetPinned] = usePersistedGrimoireSheetPin(gameCode);
  const [nightOrderState, setNightOrderState] = usePersistedNightOrderState(
    gameCode,
    snapshot.game.phase === "setup" ? undefined : snapshot.game.dayNumber,
  );
  const view = useGrimoireView(sheetPinned, snapshot);
  const { openPanel, selectedSeatId, selectedReminderId, pendingReminder } =
    view;
  const [activeReveal, setActiveReveal] = useState<ActiveReveal | null>(null);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const pickerSeat =
    pickerTarget?.type === "seat"
      ? snapshot.seats.find((seat) => seat.id === pickerTarget.seatId)
      : undefined;
  const [redacted, setRedacted] = useState(false);
  const {
    updateSeat,
    chooseRole,
    chooseBluff,
    addPlayer,
    removePlayer,
    distributeRoles,
    clearAssignments,
    addReminder,
    removeReminder,
    movePlayer,
    moveReminder,
    arrangeInCircle,
  } = useGrimoireActions({ commit });

  const bluffs = useMemo(
    () =>
      snapshot.gameTokens
        .filter((token) => token.tokenType === "bluff")
        .sort((a, b) => a.position - b.position),
    [snapshot.gameTokens],
  );
  const selectedReminder = useMemo(
    () =>
      snapshot.gameTokens.find(
        (token) =>
          token.tokenType === "reminder" && token.id === selectedReminderId,
      ) ?? null,
    [selectedReminderId, snapshot.gameTokens],
  );
  const sheetSuspended =
    openPanel === "game" && pendingReminder !== null && !sheetPinned;
  const sheetVisible = openPanel !== null && !sheetSuspended;

  const guideTarget =
    view.guideStep &&
    openPanel !== "script" &&
    !pendingReminder &&
    !selectedReminder
      ? getGuideTarget(
          view.guideStep,
          sheetVisible ? view.gameView : null,
          snapshot.game,
        )
      : null;

  useKeyboardShortcuts(
    [
      {
        id: "toggle-players-panel",
        key: "p",
        enabled: !redacted,
        onTrigger: () => view.togglePanel("players"),
      },
      {
        id: "toggle-game-panel",
        key: "g",
        enabled: !redacted,
        onTrigger: () => view.togglePanel("game"),
      },
      {
        id: "toggle-info-panel",
        key: "i",
        enabled: !redacted,
        onTrigger: () => view.togglePanel("info"),
      },
      {
        id: "toggle-script-panel",
        key: "r",
        enabled: !redacted,
        onTrigger: () => view.togglePanel("script"),
      },
      {
        id: "close-character-picker",
        key: "c",
        enabled: pickerTarget?.type === "seat",
        allowInModal: true,
        onTrigger: () => setPickerTarget(null),
      },
      {
        id: "select-previous-player",
        key: "[",
        enabled: !redacted && snapshot.seats.length > 0,
        allowRepeat: true,
        onTrigger: () => handleSelectAdjacentSeat(-1),
      },
      {
        id: "select-next-player",
        key: "]",
        enabled: !redacted && snapshot.seats.length > 0,
        allowRepeat: true,
        onTrigger: () => handleSelectAdjacentSeat(1),
      },
      {
        id: "close-current-controls",
        key: "Escape",
        enabled: Boolean(
          pendingReminder !== null ||
          selectedReminderId !== null ||
          selectedSeatId !== null ||
          openPanel !== null,
        ),
        onTrigger: view.dismissLayer,
      },
    ],
    !guideTarget,
  );

  if (gameUnavailable) {
    return (
      <PageError
        title="Game unavailable"
        message="This game may have ended, or this link is no longer valid."
      />
    );
  }

  const setupReminderWarnings = getSetupReminderWarnings(
    snapshot.seats,
    snapshot.gameTokens,
  );

  function handleSelectAdjacentSeat(direction: -1 | 1) {
    const seatId = getAdjacentSeatId(snapshot.seats, selectedSeatId, direction);
    if (seatId) view.selectSeat(seatId);
  }

  function handleRemovePlayer(seatId: string) {
    removePlayer(seatId);
    view.clearSeat();
  }

  function completeNightStep(nightStep?: NightOrderStep) {
    if (nightStep) {
      setNightOrderState(
        setNightOrderStepComplete(nightOrderState, nightStep, true),
      );
    }
  }

  function handlePlaceReminder(seatId: string) {
    if (!pendingReminder) return;
    const placed = addReminder(seatId, pendingReminder);
    if (placed) completeNightStep(pendingReminder.nightStep);
    view.setPendingReminder(null);
  }

  function handleRemoveReminder(tokenId: string) {
    removeReminder(tokenId);
    if (tokenId === selectedReminderId) view.clearReminder();
  }

  function handleDistributeRoles(roleIds: string[]) {
    distributeRoles(roleIds);
    if (!view.guideStep) view.reset();
  }

  function handleClearAssignments() {
    clearAssignments();
    view.clearSeat();
  }

  function handleNightReveal(
    action: NightRevealAction,
    nightStep: NightOrderStep,
  ) {
    if (action.kind === "choose-role") {
      setPickerTarget({
        type: "reveal",
        heading: action.chooseRoleHeading,
        nightStep,
      });
      return;
    }
    handlePlayerReveal(action.reveal, nightStep);
  }

  function handlePlayerReveal(
    reveal: PlayerReveal,
    nightStep?: NightOrderStep,
  ) {
    if (!canShowPlayerReveal(reveal, bluffs)) return;
    setActiveReveal({ reveal, nightStep });
  }

  function handleReturnToGrimoire() {
    completeNightStep(activeReveal?.nightStep);
    setActiveReveal(null);
  }

  function handleShowSeatCharacter(seatId: string) {
    const roleId = snapshot.seats.find((seat) => seat.id === seatId)?.roleId;
    if (!roleId) return;
    handlePlayerReveal({ type: "role", heading: "You Are", roleId });
  }

  function handleRedactedChange(nextRedacted: boolean) {
    setRedacted(nextRedacted);
    if (!nextRedacted) return;
    view.dismissGuide();

    view.reset();
    setPickerTarget(null);
    setActiveReveal(null);
  }

  return (
    <main
      data-guide-step={guideTarget}
      className={cn(
        "storyteller-shell",
        openPanel !== null && sheetPinned && !redacted && "is-sheet-pinned",
        redacted && "is-redacted",
      )}
    >
      <StorytellerSyncBanner game={game} />
      <GrimoireToolbar
        game={snapshot.game}
        actorRole="storyteller"
        guide={view.guideButton}
        saving={saveState === "saving"}
        redacted={redacted}
        onRedactedChange={handleRedactedChange}
      />

      <div
        className="grimoire-workspace"
        data-phase={redacted ? undefined : snapshot.game.phase}
      >
        <GrimoireBoard
          editionId={snapshot.game.edition}
          seats={snapshot.seats}
          gameTokens={snapshot.gameTokens}
          redacted={redacted}
          selectedSeatId={selectedSeatId}
          selectedReminderId={selectedReminderId}
          placingReminder={pendingReminder !== null}
          shortcutsEnabled={!redacted && !view.guideStep}
          guideStep={guideTarget ? view.guideStep : undefined}
          onlineSeatIds={presence.onlineSeatIds}
          presenceAvailable={presence.status === "connected"}
          onSelectSeat={view.selectSeat}
          onSelectReminder={view.selectReminder}
          onRemoveReminder={handleRemoveReminder}
          onPlaceReminder={handlePlaceReminder}
          onClearSelection={view.clearSelection}
          onRenameSeat={(seatId, playerName) =>
            updateSeat(seatId, { playerName })
          }
          onChooseRole={(seatId) => setPickerTarget({ type: "seat", seatId })}
          onShowCharacter={handleShowSeatCharacter}
          onSetAlive={(seatId, alive) => {
            const seat = snapshot.seats.find(
              (candidate) => candidate.id === seatId,
            );
            updateSeat(seatId, {
              alive,
              ghostVoteAvailable: alive
                ? true
                : (seat?.ghostVoteAvailable ?? true),
            });
          }}
          onSetAlignment={(seatId, alignment) =>
            commit({ setAlignment: { seatId, alignment } })
          }
          onSetGhostVote={(seatId, ghostVoteAvailable) =>
            updateSeat(seatId, { ghostVoteAvailable })
          }
          onAddReminder={addReminder}
          onMovePlayer={movePlayer}
          onMoveReminder={moveReminder}
        />
        {!redacted && (
          <DemonBluffRack
            bluffs={bluffs}
            onChooseBluff={(slot) => setPickerTarget({ type: "bluff", slot })}
            onClearBluff={(slot) => chooseBluff(slot, null)}
          />
        )}
      </div>

      {!redacted && (
        <StorytellerDock
          selectedReminder={openPanel === null ? selectedReminder : null}
          reminderOwner={
            selectedReminder?.seatId
              ? (snapshot.seats.find(
                  (seat) => seat.id === selectedReminder.seatId,
                ) ?? null)
              : null
          }
          pendingReminder={pendingReminder}
          playersOpen={openPanel === "players"}
          gameOpen={openPanel === "game"}
          infoOpen={openPanel === "info"}
          scriptOpen={openPanel === "script"}
          sheetVisible={sheetVisible}
          onOpenPlayers={() => view.togglePanel("players")}
          onOpenGame={() => view.togglePanel("game")}
          onOpenInfo={() => view.togglePanel("info")}
          onOpenScript={() => view.togglePanel("script")}
          onRemoveSelectedReminder={() => {
            if (!selectedReminder) return;
            handleRemoveReminder(selectedReminder.id);
          }}
          onCloseSelectedReminder={view.clearReminder}
          onCancelReminderPlacement={() => view.setPendingReminder(null)}
        />
      )}

      {!redacted && (
        <GrimoireSideSheet
          gameView={view.gameView}
          onGameViewChange={view.changeGameView}
          keepGameMounted={view.guideStep === "game" && openPanel === "script"}
          events={snapshot.events}
          phaseControls={{
            game: snapshot.game,
            onChangePhase: commit,
          }}
          panel={openPanel}
          shortcutsEnabled={
            !view.guideStep &&
            selectedSeatId === null &&
            selectedReminderId === null &&
            pendingReminder === null
          }
          editionId={snapshot.game.edition}
          seats={snapshot.seats}
          gameTokens={snapshot.gameTokens}
          pinned={sheetPinned}
          suspended={sheetSuspended}
          pendingReminder={pendingReminder}
          referenceView={referenceView}
          nightOrderState={nightOrderState}
          onNightOrderStateChange={setNightOrderState}
          onPinnedChange={setSheetPinned}
          onReferenceViewChange={setReferenceView}
          onClose={view.closePanel}
          onSelectSeat={view.selectSeat}
          onChooseRole={(seatId) => setPickerTarget({ type: "seat", seatId })}
          onClearRole={(seatId) => chooseRole(seatId, null)}
          onRemovePlayer={handleRemovePlayer}
          onRename={(seatId, playerName) => updateSeat(seatId, { playerName })}
          onAddPlayer={addPlayer}
          onDistributeRoles={handleDistributeRoles}
          onClearAssignments={handleClearAssignments}
          onArrangeCircle={arrangeInCircle}
          onPlaceNightReminder={view.setPendingReminder}
          onCancelReminderPlacement={() => view.setPendingReminder(null)}
          onNightReveal={handleNightReveal}
          onReveal={handlePlayerReveal}
          onChooseRevealRole={(heading) =>
            setPickerTarget({ type: "reveal", heading })
          }
        />
      )}
      {!redacted && (
        <CharacterSelectionDialog
          selectionMode="single"
          closeLabel="Close Character Picker"
          open={pickerTarget !== null}
          editionId={snapshot.game.edition}
          title={
            pickerTarget?.type === "bluff"
              ? "Choose a Demon Bluff"
              : pickerTarget?.type === "reveal"
                ? `Choose a Character to Show with “${pickerTarget.heading}”`
                : pickerTarget?.type === "seat"
                  ? `Choose a Character for ${pickerSeat?.playerName ?? "Player"}`
                  : "Choose a Character"
          }
          selectedRoleId={
            pickerTarget?.type === "seat"
              ? (pickerSeat?.roleId ?? null)
              : pickerTarget?.type === "bluff"
                ? (bluffs.find((token) => token.position === pickerTarget.slot)
                    ?.roleId ?? null)
                : null
          }
          usedRoleIds={snapshot.seats.flatMap((seat) =>
            seat.roleId ? [seat.roleId] : [],
          )}
          bluffRoleIds={bluffs.flatMap((bluff) =>
            bluff.roleId ? [bluff.roleId] : [],
          )}
          teams={
            pickerTarget?.type === "bluff" ? residentTeams : assignableTeams
          }
          onOpenChange={(open) => !open && setPickerTarget(null)}
          onSelect={(roleId) => {
            if (pickerTarget?.type === "seat")
              chooseRole(pickerTarget.seatId, roleId);
            if (pickerTarget?.type === "bluff")
              chooseBluff(pickerTarget.slot, roleId);
            if (pickerTarget?.type === "reveal" && roleId) {
              handlePlayerReveal(
                { type: "role", heading: pickerTarget.heading, roleId },
                pickerTarget.nightStep,
              );
            }
            setPickerTarget(null);
          }}
        />
      )}

      {!redacted && (
        <PlayerRevealScreen
          reveal={activeReveal?.reveal ?? null}
          seats={snapshot.seats}
          gameTokens={snapshot.gameTokens}
          onClose={handleReturnToGrimoire}
        />
      )}

      {!redacted && setupReminderWarnings.length > 0 && (
        <SetupReminderWarningTray
          warnings={setupReminderWarnings}
          pendingReminderKey={pendingReminder?.key ?? null}
          onSelectReminder={view.toggleSetupReminder}
        />
      )}

      {guideTarget && (
        <StorytellerGuide
          target={guideTarget}
          steps={view.guideSteps}
          game={snapshot.game}
          seats={snapshot.seats}
          panelOpen={sheetVisible}
          pinned={sheetPinned}
          selectedSeatId={selectedSeatId}
          onStep={view.showStep}
          onDismiss={view.dismissGuide}
        />
      )}
      <div className="portrait-notice">
        <RotateCcw className="size-5" />
        <p>Rotate to landscape for the grimoire.</p>
      </div>
    </main>
  );
}
