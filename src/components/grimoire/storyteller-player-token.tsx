"use client";

import { useDraggable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { useState } from "react";

import { PlayerNameInput } from "@/components/grimoire/player-name-input";
import {
  PlayerTokenView,
  StaticPlayerTokenName,
} from "@/components/grimoire/player-token";
import { createStorytellerPlayerTokenModel } from "@/components/grimoire/player-token-model";
import {
  PlayerPresenceDot,
  type PlayerPresenceStatus,
} from "@/components/grimoire/player-presence-dot";
import type { Seat } from "@/lib/game-data/types";
import type { ReminderLabelSide } from "@/lib/reminder-layout";

export function StorytellerPlayerToken({
  seat,
  selected,
  tokenSize,
  labelSide,
  redacted,
  positionLocked = false,
  presenceStatus,
  onSelect,
  onRename,
}: {
  seat: Seat;
  selected: boolean;
  tokenSize: number;
  labelSide: ReminderLabelSide;
  redacted: boolean;
  positionLocked?: boolean;
  presenceStatus?: PlayerPresenceStatus;
  onSelect: () => void;
  onRename: (playerName: string) => void;
}) {
  const model = createStorytellerPlayerTokenModel(seat);
  const [editingName, setEditingName] = useState(false);
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({
      id: `player:${seat.id}`,
      disabled: redacted || positionLocked,
    });

  return (
    <PlayerTokenView
      model={model}
      selected={selected}
      tokenSize={tokenSize}
      labelSide={labelSide}
      redacted={redacted}
      variant="storyteller"
      presenceStatus={presenceStatus}
      isDragging={isDragging}
      transform={CSS.Translate.toString(transform)}
      containerRef={setNodeRef}
      buttonProps={positionLocked ? undefined : { ...listeners, ...attributes }}
      onSelect={onSelect}
      nameControl={
        redacted ? (
          <StaticPlayerTokenName
            name={seat.playerName}
            presenceStatus={presenceStatus}
          />
        ) : editingName ? (
          <PlayerNameInput
            className="player-name-input"
            aria-label={`Rename ${seat.playerName}`}
            playerName={seat.playerName}
            onRename={onRename}
            onFinish={() => setEditingName(false)}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          />
        ) : (
          <span className="player-name-line">
            <button
              type="button"
              aria-label={`Rename ${seat.playerName}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
                setEditingName(true);
              }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {seat.playerName}
            </button>
            {presenceStatus && <PlayerPresenceDot status={presenceStatus} />}
          </span>
        )
      }
    />
  );
}
