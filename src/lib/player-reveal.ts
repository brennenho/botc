import type {
  Alignment,
  GameToken,
  NightOrderEntry,
} from "@/lib/game-data/types";
import {
  DEMON_BLUFF_SLOTS,
  reconcileDemonBluffs,
} from "@/lib/game-state/demon-bluffs";

export const DEMON_BLUFF_COUNT = DEMON_BLUFF_SLOTS.length;

export type InformationQuestion =
  "Did you vote today?" | "Did you nominate today?";

const ROLE_INFO_TOKENS = [
  "This character selected you",
  "This player is",
] as const;

export type RoleRevealHeading = "You are" | (typeof ROLE_INFO_TOKENS)[number];

export type PlayerReveal =
  | { type: "demon-bluffs" }
  | { type: "demon-information" }
  | { type: "minion-information" }
  | { type: "traveller-information" }
  | { type: "role"; heading: RoleRevealHeading; roleId: string }
  | { type: "alignment"; alignment: Alignment }
  | { type: "question"; question: InformationQuestion };

export type NightRevealAction =
  | {
      kind: "reveal";
      id: string;
      label: string;
      reveal: PlayerReveal;
    }
  | {
      kind: "choose-role";
      id: string;
      label: string;
      chooseRoleHeading: RoleRevealHeading;
    };

export function getDemonBluffCount(gameTokens: GameToken[]) {
  return reconcileDemonBluffs(
    gameTokens.filter((token) => token.tokenType === "bluff"),
  ).length;
}

export function canShowPlayerReveal(
  reveal: PlayerReveal,
  gameTokens: GameToken[],
) {
  if (reveal.type !== "demon-bluffs" && reveal.type !== "demon-information") {
    return true;
  }

  return getDemonBluffCount(gameTokens) === DEMON_BLUFF_COUNT;
}

function hasInfoToken(entry: NightOrderEntry, token: string) {
  return entry.reminder.includes(`*${token.toUpperCase()}*`);
}

export function getNightRevealActions(
  entry: NightOrderEntry,
): NightRevealAction[] {
  if (entry.id === "minioninfo") {
    return [
      {
        kind: "reveal",
        id: "show-demon",
        label: "Show the Demon",
        reveal: { type: "minion-information" },
      },
    ];
  }

  if (entry.id === "demoninfo") {
    return [
      {
        kind: "reveal",
        id: "show-demon-information",
        label: "Show Demon information",
        reveal: { type: "demon-information" },
      },
    ];
  }

  if (!entry.role) return [];

  const actions: NightRevealAction[] = [];

  if (hasInfoToken(entry, "You are")) {
    actions.push({
      kind: "choose-role",
      id: "show-you-are",
      label: "Show their character",
      chooseRoleHeading: "You are",
    });
  }

  for (const heading of ROLE_INFO_TOKENS) {
    if (!hasInfoToken(entry, heading)) continue;
    actions.push({
      kind: "reveal",
      id: `show-${heading.toLowerCase().replaceAll(" ", "-")}`,
      label:
        heading === "This character selected you"
          ? "Show who selected them"
          : "Show player information",
      reveal: { type: "role", heading, roleId: entry.role.id },
    });
  }

  if (hasInfoToken(entry, "These characters are not in play")) {
    actions.push({
      kind: "reveal",
      id: "show-not-in-play",
      label: "Show Demon bluffs",
      reveal: { type: "demon-bluffs" },
    });
  }

  return actions;
}
