"use client";

import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useId, useMemo, useRef, useState, type CSSProperties } from "react";

import { DraggableReminderToken } from "@/components/storyteller/draggable-reminder-token";
import { PlayerContextMenu } from "@/components/storyteller/player-context-menu";
import { StorytellerPlayerToken } from "@/components/grimoire/storyteller-player-token";
import type {
  Alignment,
  GameScript,
  GameToken,
  Seat,
} from "@/lib/game-data/types";
import {
  getBoardDrop,
  getGrimoireBoardLayout,
  getReminderPreviewPositions,
} from "@/lib/grimoire-board-layout";
import type { CanvasPosition, ReminderPlacement } from "@/lib/grimoire-canvas";
import { getPlayerLabelSide } from "@/lib/reminder-layout";
import type { ReminderDefinition } from "@/lib/reminders";
import { getPlayerMenuPlacement } from "@/lib/player-menu-layout";
import type { GuideStep } from "@/hooks/use-grimoire-view";
import { useTownCircleLayout } from "@/hooks/use-town-circle-layout";
import {
  isDefaultTownCrowded,
  STORYTELLER_BOARD_INSETS,
} from "@/lib/town-circle-layout";
import { cn } from "@/lib/utils";

export function GrimoireBoard({
  editionId,
  seats,
  gameTokens,
  redacted,
  guideStep,
  selectedSeatId,
  selectedReminderId,
  placingReminder,
  shortcutsEnabled,
  onlineSeatIds = new Set<string>(),
  presenceAvailable = false,
  onSelectSeat,
  onSelectReminder,
  onRemoveReminder,
  onPlaceReminder,
  onClearSelection,
  onRenameSeat,
  onChooseRole,
  onShowCharacter,
  onSetAlive,
  onSetAlignment,
  onSetGhostVote,
  onAddReminder,
  onMovePlayer,
  onMoveReminder,
}: {
  editionId: GameScript;
  seats: Seat[];
  gameTokens: GameToken[];
  redacted: boolean;
  guideStep?: GuideStep;
  selectedSeatId: string | null;
  selectedReminderId: string | null;
  placingReminder: boolean;
  shortcutsEnabled: boolean;
  onlineSeatIds?: ReadonlySet<string>;
  presenceAvailable?: boolean;
  onSelectSeat: (seatId: string) => void;
  onSelectReminder: (tokenId: string) => void;
  onRemoveReminder: (tokenId: string) => void;
  onPlaceReminder: (seatId: string) => void;
  onClearSelection: () => void;
  onRenameSeat: (seatId: string, playerName: string) => void;
  onChooseRole: (seatId: string) => void;
  onShowCharacter: (seatId: string) => void;
  onSetAlive: (seatId: string, alive: boolean) => void;
  onSetAlignment: (seatId: string, alignment: Alignment) => void;
  onSetGhostVote: (seatId: string, available: boolean) => void;
  onAddReminder: (seatId: string, definition: ReminderDefinition) => void;
  onMovePlayer: (seatId: string, position: CanvasPosition) => void;
  onMoveReminder: (
    tokenId: string,
    placement: ReminderPlacement,
    seatId?: string,
  ) => void;
}) {
  const dndContextId = useId();
  const guidingPlayer = guideStep === "token";
  const boardRef = useRef<HTMLDivElement>(null);
  const { boardSize, compact, layout } = useTownCircleLayout(
    boardRef,
    seats.length,
    STORYTELLER_BOARD_INSETS,
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragDelta, setDragDelta] = useState({ x: 0, y: 0 });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 160, tolerance: 8 },
    }),
  );

  const fittedLayout = useMemo(
    () =>
      compact || isDefaultTownCrowded(boardSize, seats.length) ? layout : null,
    [boardSize, compact, layout, seats.length],
  );
  const board = useMemo(
    () =>
      getGrimoireBoardLayout({
        seats,
        gameTokens,
        redacted,
        boardSize,
        compact,
        fittedLayout,
      }),
    [seats, gameTokens, redacted, boardSize, compact, fittedLayout],
  );
  const { playerSize: tokenSize, reminderSize } = board.geometry;
  const drop = activeId ? getBoardDrop(board, activeId, dragDelta) : null;
  const snapPreview = drop?.snapTarget;
  const previewPositions = getReminderPreviewPositions(board, drop);
  const selectedPlayer = redacted
    ? null
    : board.players.find(({ seat }) => seat.id === selectedSeatId);
  const selectedSeat = selectedPlayer?.seat;
  const playerMenu = selectedPlayer
    ? getPlayerMenuPlacement({
        playerPosition: selectedPlayer.position,
        guideRightInset: guidingPlayer
          ? STORYTELLER_BOARD_INSETS.right
          : undefined,
        boardSize,
        tokenSize,
      })
    : null;

  function handleDragEnd(event: DragEndEvent) {
    const target = getBoardDrop(board, String(event.active.id), event.delta);
    clearDrag();
    if (!target) return;

    if (target.kind === "player") {
      const seatId = target.player.seat.id;
      onMovePlayer(seatId, target.position);
      if (guidingPlayer && selectedSeat && selectedSeat.id !== seatId)
        onSelectSeat(seatId);
      return;
    }
    const { reminder, snapTarget, position } = target;
    if (snapTarget) {
      onMoveReminder(
        reminder.token.id,
        { mode: "anchored", order: snapTarget.order },
        snapTarget.seatId,
      );
    } else {
      onMoveReminder(reminder.token.id, {
        mode: "free",
        canvasPosition: position,
      });
    }
  }

  function handleDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    setActiveId(id);
    setDragDelta({ x: 0, y: 0 });
    if (!guideStep && id.startsWith("player:")) onClearSelection();
  }

  function handleDragMove(event: DragMoveEvent) {
    setDragDelta(event.delta);
  }

  function clearDrag() {
    setActiveId(null);
    setDragDelta({ x: 0, y: 0 });
  }

  return (
    <DndContext
      id={dndContextId}
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={clearDrag}
    >
      <div className="grimoire-frame">
        <div
          ref={boardRef}
          className={cn("grimoire-board", compact && "is-compact-layout")}
          data-dragging={activeId ? "" : undefined}
          data-layout-density={fittedLayout?.density}
          onClick={(event) => {
            if (event.target === event.currentTarget) onClearSelection();
          }}
        >
          {board.players.map(({ seat, position }) => {
            const playerPosition =
              drop?.kind === "player" && drop.player.seat === seat
                ? drop.dragPosition
                : position;

            return (
              <div
                key={seat.id}
                className={`canvas-player-position ${
                  activeId === `player:${seat.id}` ? "is-dragging" : ""
                } ${
                  !redacted &&
                  (placingReminder || snapPreview?.seatId === seat.id)
                    ? "is-reminder-target"
                    : ""
                }`}
                style={{ left: `${position.x}%`, top: `${position.y}%` }}
              >
                <StorytellerPlayerToken
                  seat={seat}
                  selected={!redacted && selectedSeatId === seat.id}
                  tokenSize={tokenSize}
                  labelSide={getPlayerLabelSide({ playerPosition })}
                  redacted={redacted}
                  positionLocked={compact}
                  presenceStatus={
                    presenceAvailable && seat.claimedByPlayer
                      ? onlineSeatIds.has(seat.id)
                        ? "online"
                        : "offline"
                      : undefined
                  }
                  onSelect={() =>
                    placingReminder
                      ? onPlaceReminder(seat.id)
                      : onSelectSeat(seat.id)
                  }
                  onRename={(playerName) => onRenameSeat(seat.id, playerName)}
                />
              </div>
            );
          })}
          {board.reminders.map(({ token: reminder, seat, anchoredOrder }) => {
            const isDragging = activeId === `reminder:${reminder.id}`;
            const previewPosition = previewPositions.get(reminder.id);
            const position =
              previewPosition ?? board.reminderPositions.get(reminder.id);
            if (!position) return null;

            return (
              <div
                key={reminder.id}
                data-on-selected-seat={seat === selectedSeat || undefined}
                data-guide-target={
                  guidingPlayer &&
                  !compact &&
                  seat === selectedSeat &&
                  anchoredOrder !== null
                    ? "reminder"
                    : undefined
                }
                className={`canvas-reminder-position ${
                  isDragging ? "is-dragging" : ""
                } ${snapPreview && previewPosition ? "is-reflowing" : ""}`}
                style={{ left: `${position.x}%`, top: `${position.y}%` }}
              >
                <DraggableReminderToken
                  reminder={reminder}
                  playerName={seat.playerName}
                  size={reminderSize}
                  selected={selectedReminderId === reminder.id}
                  positionLocked={compact}
                  onSelect={() => onSelectReminder(reminder.id)}
                  onRemove={() => onRemoveReminder(reminder.id)}
                />
              </div>
            );
          })}
          {snapPreview && (
            <div
              className="reminder-snap-preview"
              style={{
                left: `${snapPreview.position.x}%`,
                top: `${snapPreview.position.y}%`,
                width: reminderSize,
                height: reminderSize,
              }}
              aria-hidden="true"
            />
          )}
          {selectedSeat && playerMenu && (
            <PlayerContextMenu
              editionId={editionId}
              seat={selectedSeat}
              seats={seats}
              gameTokens={gameTokens}
              shortcutsEnabled={shortcutsEnabled}
              side={playerMenu.side}
              style={
                {
                  left: playerMenu.left,
                  top: playerMenu.top,
                  width: playerMenu.width,
                  "--player-menu-anchor-y": `${playerMenu.anchorOffset}px`,
                } as CSSProperties
              }
              onClose={onClearSelection}
              onChooseRole={() => onChooseRole(selectedSeat.id)}
              onShowCharacter={() => onShowCharacter(selectedSeat.id)}
              onSetAlive={(alive) => onSetAlive(selectedSeat.id, alive)}
              onSetAlignment={(alignment) =>
                onSetAlignment(selectedSeat.id, alignment)
              }
              onSetGhostVote={(available) =>
                onSetGhostVote(selectedSeat.id, available)
              }
              onAddReminder={(definition) =>
                onAddReminder(selectedSeat.id, definition)
              }
            />
          )}
        </div>
      </div>
    </DndContext>
  );
}
