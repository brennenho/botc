import { editions, getEdition, getRolesByTeam } from "./catalog";
import type { GameScript, ResidentTeam, Team } from "./types";

export const characterSheetTeams = [
  "townsfolk",
  "outsider",
  "minion",
  "demon",
] as const satisfies readonly ResidentTeam[];

const customSheetTeams: readonly Team[] = [
  ...characterSheetTeams,
  "traveller",
  "fabled",
  "loric",
];

export function getCharacterSheetDefinition(editionId: GameScript) {
  const rolesByTeam = getRolesByTeam(editionId);

  const teams: readonly Team[] =
    typeof editionId === "object"
      ? customSheetTeams.filter((team) => rolesByTeam[team].length > 0)
      : characterSheetTeams;
  return {
    edition: getEdition(editionId),
    groups: teams.map((team) => ({
      team,
      roles: rolesByTeam[team],
    })),
  };
}

export function getTravellerSheetDefinition() {
  const groups = editions.map((edition) => ({
    edition,
    roles: getRolesByTeam(edition.id).traveller,
  }));

  return {
    groups,
    roleCount: groups.reduce((count, group) => count + group.roles.length, 0),
  };
}
