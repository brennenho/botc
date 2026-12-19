"use client";

import { useState } from "react";

import type { GameToken, Seat } from "@/lib/game-data/types";
import type { NightOrderStep } from "@/lib/night-order-state";
import {
  canShowPlayerReveal,
  type NightRevealAction,
  type PlayerReveal,
  type RoleRevealHeading,
} from "@/lib/player-reveal";

type CharacterDialog =
  | { type: "assign"; seatId: string }
  | {
      type: "choose-reveal";
      heading: RoleRevealHeading;
      nightStep?: NightOrderStep;
    }
  | { type: "reveal"; reveal: PlayerReveal; nightStep?: NightOrderStep };

export function useCharacterDialogs({
  seats,
  bluffs,
  chooseRole,
  completeNightStep,
}: {
  seats: Seat[];
  bluffs: GameToken[];
  chooseRole: (seatId: string, roleId: string) => void;
  completeNightStep: (step: NightOrderStep) => void;
}) {
  const [dialog, setDialog] = useState<CharacterDialog | null>(null);
  const assigning = dialog?.type === "assign";
  const seat = assigning
    ? seats.find((candidate) => candidate.id === dialog.seatId)
    : undefined;

  function pickerTitle() {
    if (assigning)
      return `Choose a Character for ${seat?.playerName ?? "Player"}`;
    if (dialog?.type === "choose-reveal")
      return `Choose a character to show with “${dialog.heading}”`;
    return "Choose a Character";
  }

  function close() {
    setDialog(null);
  }

  function openRevealPicker(
    heading: RoleRevealHeading,
    nightStep?: NightOrderStep,
  ) {
    setDialog({ type: "choose-reveal", heading, nightStep });
  }

  function showReveal(reveal: PlayerReveal, nightStep?: NightOrderStep) {
    if (canShowPlayerReveal(reveal, bluffs))
      setDialog({ type: "reveal", reveal, nightStep });
  }

  function showNightReveal(action: NightRevealAction, step: NightOrderStep) {
    if (action.kind === "choose-role")
      openRevealPicker(action.chooseRoleHeading, step);
    else showReveal(action.reveal, step);
  }

  function showSeatCharacter(seatId: string) {
    const roleId = seats.find((candidate) => candidate.id === seatId)?.roleId;
    if (roleId) showReveal({ type: "role", heading: "You are", roleId });
  }

  function selectRole(roleId: string) {
    if (assigning) {
      chooseRole(dialog.seatId, roleId);
      close();
    } else if (dialog?.type === "choose-reveal") {
      showReveal(
        { type: "role", heading: dialog.heading, roleId },
        dialog.nightStep,
      );
    }
  }

  function returnToGrimoire() {
    if (dialog?.type === "reveal" && dialog.nightStep)
      completeNightStep(dialog.nightStep);
    close();
  }

  return {
    assigning,
    openSeatPicker: (seatId: string) => setDialog({ type: "assign", seatId }),
    openRevealPicker,
    showSeatCharacter,
    showNightReveal,
    showReveal,
    close,
    picker: {
      open: assigning || dialog?.type === "choose-reveal",
      title: pickerTitle(),
      selectedRoleId: seat?.roleId ?? null,
      onSelect: selectRole,
      onOpenChange: (open: boolean) => {
        // A closing picker must never dismiss the private screen that replaced it.
        if (!open)
          setDialog((current) => (current?.type === "reveal" ? current : null));
      },
    },
    reveal: dialog?.type === "reveal" ? dialog.reveal : null,
    returnToGrimoire,
  };
}
