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
import { StorytellerGuide } from "@/components/storyteller/storyteller-guide";
import { StorytellerSyncBanner } from "@/components/storyteller/storyteller-sync-banner";
import {
  StorytellerDock,
  storytellerPanels,
} from "@/components/storyteller/storyteller-dock";
import { PageError } from "@/components/ui/page-error";
import { useCharacterDialogs } from "@/hooks/use-character-dialogs";
import { useGamePresence } from "@/hooks/use-game-presence";
import { useGrimoireActions } from "@/hooks/use-grimoire-actions";
import { useGrimoireView } from "@/hooks/use-grimoire-view";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { usePersistedGrimoireSheetPin } from "@/hooks/use-persisted-grimoire-sheet-pin";
import { usePersistedNightOrderState } from "@/hooks/use-persisted-night-order-state";
import { useStorytellerGame } from "@/hooks/use-storyteller-game";
import { isTerminalGameError } from "@/lib/app-error";
import { getSetupReminderWarnings } from "@/lib/game-data";
import { ASSIGNABLE_TEAMS } from "@/lib/game-data/constants";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { getAdjacentSeatId } from "@/lib/keyboard-shortcuts";
import {
  setNightOrderStepComplete,
  type NightOrderStep,
  type ReminderTarget,
} from "@/lib/night-order-state";
import { startStorytellerSessionReplay } from "@/lib/observability/client";
import { cn } from "@/lib/utils";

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
    game.pendingCount ? undefined : snapshot.gameTokens,
    snapshot.game.phase === "setup" ? undefined : snapshot.game.dayNumber,
  );
  const view = useGrimoireView(sheetPinned, snapshot);
  const {
    openPanel,
    selectedSeatId,
    selectedReminderId,
    pendingReminder,
    guideTarget,
  } = view;
  const placingReminder = pendingReminder !== null;
  const [redacted, setRedacted] = useState(false);
  const {
    updateSeat,
    chooseRole,
    chooseBluffs,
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
  const usedRoleIds = snapshot.seats.flatMap((seat) =>
    seat.roleId ? [seat.roleId] : [],
  );
  const dialogs = useCharacterDialogs({
    seats: snapshot.seats,
    bluffs,
    chooseRole,
    completeNightStep,
  });

  useKeyboardShortcuts(
    [
      ...storytellerPanels.map(({ id, shortcut }) => ({
        id: `toggle-${id}-panel`,
        key: shortcut,
        enabled: !redacted,
        onTrigger: () => view.togglePanel(id),
      })),
      {
        id: "close-character-picker",
        key: "c",
        enabled: dialogs.assigning,
        allowInModal: true,
        onTrigger: dialogs.close,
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
        enabled: view.hasSelection || openPanel !== null,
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

  function completeNightStep(
    nightStep: NightOrderStep,
    target?: ReminderTarget,
  ) {
    setNightOrderState(
      setNightOrderStepComplete(nightOrderState, nightStep, true, target),
    );
  }

  function handlePlaceReminder(seatId: string) {
    if (!pendingReminder) return;
    const placed = addReminder(seatId, pendingReminder);
    if (placed && pendingReminder.nightStep)
      completeNightStep(pendingReminder.nightStep, {
        seatId,
        reminderKey: pendingReminder.key,
      });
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

  function handleRedactedChange(nextRedacted: boolean) {
    setRedacted(nextRedacted);
    if (!nextRedacted) return;
    view.dismissGuide();
    view.reset();
    dialogs.close();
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
          placingReminder={placingReminder}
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
          onChooseRole={dialogs.openSeatPicker}
          onShowCharacter={dialogs.showSeatCharacter}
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
          <div className="board-token-groups">
            {setupReminderWarnings.length > 0 && (
              <SetupReminderWarningTray
                warnings={setupReminderWarnings}
                placingReminder={placingReminder}
                onSelectReminder={view.selectSetupReminder}
              />
            )}
            {!placingReminder && (
              <DemonBluffRack
                bluffs={bluffs}
                editionId={snapshot.game.edition}
                usedRoleIds={usedRoleIds}
                onConfirm={chooseBluffs}
              />
            )}
          </div>
        )}
      </div>

      {!redacted && (
        <StorytellerDock
          selectedReminder={view.dockReminder}
          reminderOwner={view.reminderOwner}
          pendingReminder={pendingReminder}
          openPanel={openPanel}
          sheetVisible={view.sheetVisible}
          onTogglePanel={view.togglePanel}
          onRemoveSelectedReminder={handleRemoveReminder}
          onCloseSelectedReminder={view.clearReminder}
          onCancelReminderPlacement={() => view.setPendingReminder(null)}
        />
      )}

      {!redacted && (
        <GrimoireSideSheet
          gameView={view.gameView}
          onGameViewChange={view.changeGameView}
          keepGameMounted={view.keepGameMounted}
          events={snapshot.events}
          phaseControls={{
            game: snapshot.game,
            onChangePhase: commit,
          }}
          panel={openPanel}
          shortcutsEnabled={!view.guideStep && !view.hasSelection}
          editionId={snapshot.game.edition}
          seats={snapshot.seats}
          gameTokens={snapshot.gameTokens}
          pinned={sheetPinned}
          suspended={view.sheetSuspended}
          pendingReminder={pendingReminder}
          referenceView={referenceView}
          nightOrderState={nightOrderState}
          onNightOrderStateChange={setNightOrderState}
          onPinnedChange={setSheetPinned}
          onReferenceViewChange={setReferenceView}
          onClose={view.closePanel}
          onSelectSeat={view.selectSeat}
          onChooseRole={dialogs.openSeatPicker}
          onClearRole={(seatId) => chooseRole(seatId, null)}
          onRemovePlayer={handleRemovePlayer}
          onRename={(seatId, playerName) => updateSeat(seatId, { playerName })}
          onAddPlayer={addPlayer}
          onDistributeRoles={handleDistributeRoles}
          onClearAssignments={handleClearAssignments}
          onArrangeCircle={arrangeInCircle}
          onPlaceNightReminder={view.setPendingReminder}
          onCancelReminderPlacement={() => view.setPendingReminder(null)}
          onNightReveal={dialogs.showNightReveal}
          onReveal={dialogs.showReveal}
          onChooseRevealRole={dialogs.openRevealPicker}
        />
      )}
      {!redacted && (
        <CharacterSelectionDialog
          {...dialogs.picker}
          selectionMode="single"
          closeLabel="Close Character Picker"
          editionId={snapshot.game.edition}
          usedRoleIds={usedRoleIds}
          bluffRoleIds={bluffs.flatMap((bluff) =>
            bluff.roleId ? [bluff.roleId] : [],
          )}
          teams={ASSIGNABLE_TEAMS}
        />
      )}

      {!redacted && (
        <PlayerRevealScreen
          reveal={dialogs.reveal}
          seats={snapshot.seats}
          gameTokens={snapshot.gameTokens}
          onClose={dialogs.returnToGrimoire}
        />
      )}

      {guideTarget && (
        <StorytellerGuide
          target={guideTarget}
          steps={view.guideSteps}
          game={snapshot.game}
          seats={snapshot.seats}
          panelOpen={view.sheetVisible}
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
