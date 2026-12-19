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
  "Did You Vote Today?" | "Did You Nominate Today?";

const ROLE_INFO_TOKENS = [
  "This Character Selected You",
  "This Player Is",
] as const;

export type RoleRevealHeading = "You Are" | (typeof ROLE_INFO_TOKENS)[number];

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
        label: "Show Demon Information",
        reveal: { type: "demon-information" },
      },
    ];
  }

  if (!entry.role) return [];

  const actions: NightRevealAction[] = [];

  if (hasInfoToken(entry, "You Are")) {
    actions.push({
      kind: "choose-role",
      id: "show-you-are",
      label: "Show Their Character",
      chooseRoleHeading: "You Are",
    });
  }

  for (const heading of ROLE_INFO_TOKENS) {
    if (!hasInfoToken(entry, heading)) continue;
    actions.push({
      kind: "reveal",
      id: `show-${heading.toLowerCase().replaceAll(" ", "-")}`,
      label:
        heading === "This Character Selected You"
          ? "Show Who Selected Them"
          : "Show Player Information",
      reveal: { type: "role", heading, roleId: entry.role.id },
    });
  }

  if (hasInfoToken(entry, "These Characters Are Not in Play")) {
    actions.push({
      kind: "reveal",
      id: "show-not-in-play",
      label: "Show Demon Bluffs",
      reveal: { type: "demon-bluffs" },
    });
  }

  return actions;
}
