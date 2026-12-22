"use client";

import { Pin } from "lucide-react";
import { useRef, useState } from "react";

import {
  CharacterReference,
  type CharacterReferenceView,
} from "@/components/character-sheet/character-reference";
import {
  GamePanel,
  type GamePanelView,
} from "@/components/storyteller/game-panel";
import type { PhaseControlsProps } from "@/components/storyteller/night-phase-controls";
import { PlayerRevealPanel } from "@/components/storyteller/player-reveal-panel";
import { RosterPanel } from "@/components/storyteller/roster-sheet";
import { IconButton } from "@/components/ui/icon-button";
import { Sheet } from "@/components/ui/sheet";
import type { PendingReminder } from "@/hooks/use-grimoire-view";
import type {
  GameEvent,
  GameScript,
  GameToken,
  Seat,
} from "@/lib/game-data/types";
import type { NightOrderState, NightOrderStep } from "@/lib/night-order-state";
import type {
  NightRevealAction,
  PlayerReveal,
  RoleRevealHeading,
} from "@/lib/player-reveal";
import { cn } from "@/lib/utils";

const panelTitles = {
  players: "Players",
  game: "Game",
  info: "Player information",
  script: "Character Reference",
};
export type GrimoirePanel = keyof typeof panelTitles | null;

export function GrimoireSideSheet({
  panel: openPanel,
  phaseControls,
  gameView,
  keepGameMounted,
  onGameViewChange,
  events,
  shortcutsEnabled,
  editionId,
  seats,
  gameTokens,
  pinned,
  suspended,
  pendingReminder,
  referenceView,
  nightOrderState,
  onNightOrderStateChange,
  onPinnedChange,
  onReferenceViewChange,
  onClose,
  onSelectSeat,
  onChooseRole,
  onClearRole,
  onRemovePlayer,
  onRename,
  onAddPlayer,
  onDistributeRoles,
  onClearAssignments,
  onArrangeCircle,
  onPlaceNightReminder,
  onCancelReminderPlacement,
  onNightReveal,
  onReveal,
  onChooseRevealRole,
}: {
  panel: GrimoirePanel;
  phaseControls: PhaseControlsProps;
  gameView: GamePanelView;
  keepGameMounted: boolean;
  onGameViewChange: (view: GamePanelView) => void;
  events: GameEvent[];
  shortcutsEnabled: boolean;
  editionId: GameScript;
  seats: Seat[];
  gameTokens: GameToken[];
  pinned: boolean;
  suspended: boolean;
  pendingReminder: PendingReminder | null;
  referenceView: CharacterReferenceView;
  nightOrderState: NightOrderState;
  onNightOrderStateChange: (state: NightOrderState) => void;
  onPinnedChange: (pinned: boolean) => void;
  onReferenceViewChange: (view: CharacterReferenceView) => void;
  onClose: () => void;
  onSelectSeat: (seatId: string) => void;
  onChooseRole: (seatId: string) => void;
  onClearRole: (seatId: string) => void;
  onRemovePlayer: (seatId: string) => void;
  onRename: (seatId: string, name: string) => void;
  onAddPlayer: () => void;
  onDistributeRoles: (roleIds: string[]) => void;
  onClearAssignments: () => void;
  onArrangeCircle: () => void;
  onPlaceNightReminder: (reminder: PendingReminder) => void;
  onCancelReminderPlacement: () => void;
  onNightReveal: (action: NightRevealAction, step: NightOrderStep) => void;
  onReveal: (reveal: PlayerReveal) => void;
  onChooseRevealRole: (heading: RoleRevealHeading) => void;
}) {
  const nightOrderScrollTop = useRef(0);
  // Base UI keeps the sheet mounted during exit. Remember only its panel key.
  const [panel, setPanel] = useState<NonNullable<GrimoirePanel>>(
    openPanel ?? "players",
  );
  if (openPanel && openPanel !== panel) setPanel(openPanel);

  return (
    <Sheet
      open={openPanel !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={panelTitles[panel]}
      suspended={suspended}
      modal={false}
      backdrop={false}
      disablePointerDismissal
      className={cn(
        pinned && "is-pinned",
        panel === "players" && "roster-sheet",
      )}
      headerActions={
        <IconButton
          label={pinned ? "Unpin Sheet" : "Pin Sheet"}
          variant="quiet"
          className="sheet-pin-button"
          aria-pressed={pinned}
          onClick={() => onPinnedChange(!pinned)}
        >
          <Pin className="size-4" />
        </IconButton>
      }
    >
      <div className="sheet-panel" hidden={panel !== "players"}>
        <RosterPanel
          shortcutsEnabled={shortcutsEnabled && openPanel === "players"}
          editionId={editionId}
          seats={seats}
          gameTokens={gameTokens}
          onClose={onClose}
          onSelectSeat={onSelectSeat}
          onChooseRole={onChooseRole}
          onClearRole={onClearRole}
          onRemovePlayer={onRemovePlayer}
          onRename={onRename}
          onAddPlayer={onAddPlayer}
          onDistributeRoles={onDistributeRoles}
          onClearAssignments={onClearAssignments}
          onArrangeCircle={onArrangeCircle}
        />
      </div>
      {(panel === "game" || keepGameMounted) && (
        <div className="sheet-panel" hidden={panel !== "game"}>
          <GamePanel
            view={gameView}
            onViewChange={onGameViewChange}
            phaseControls={phaseControls}
            events={events}
            scrollTopRef={nightOrderScrollTop}
            shortcutsEnabled={shortcutsEnabled && openPanel === "game"}
            editionId={editionId}
            seats={seats}
            gameTokens={gameTokens}
            state={nightOrderState}
            pendingReminder={pendingReminder}
            onStateChange={onNightOrderStateChange}
            onPlaceReminder={onPlaceNightReminder}
            onCancelReminderPlacement={onCancelReminderPlacement}
            onReveal={onNightReveal}
          />
        </div>
      )}
      <div className="sheet-panel" hidden={panel !== "info"}>
        <PlayerRevealPanel
          seats={seats}
          gameTokens={gameTokens}
          onReveal={onReveal}
          onChooseRole={onChooseRevealRole}
        />
      </div>
      <div className="sheet-panel" hidden={panel !== "script"}>
        <CharacterReference
          editionId={editionId}
          view={referenceView}
          onViewChange={onReferenceViewChange}
        />
      </div>
    </Sheet>
  );
}
