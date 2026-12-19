import rolesRaw from "../../../public/assets/data/roles.json";
import { RESIDENT_TEAMS, TEAM_ORDER } from "./constants";
import type {
  Alignment,
  EditionId,
  GameScript,
  ResidentTeam,
  Role,
  Team,
} from "./types";

type RawRole = Omit<Role, "imagePath"> & { remindersGlobal?: string[] };

export const editions = [
  {
    id: "tb",
    name: "Trouble Brewing",
    shortName: "TB",
    logoPath: "/assets/editions/tb.webp",
  },
  {
    id: "bmr",
    name: "Bad Moon Rising",
    shortName: "BMR",
    logoPath: "/assets/editions/bmr.webp",
  },
  {
    id: "snv",
    name: "Sects & Violets",
    shortName: "S&V",
    logoPath: "/assets/editions/snv.webp",
  },
] as const satisfies readonly {
  id: EditionId;
  name: string;
  shortName: string;
  logoPath: string;
}[];

export const roles: readonly Role[] = (rolesRaw as RawRole[]).map((role) => ({
  ...role,
  imagePath: `/assets/roles/${role.id}.webp`,
  reminders: [...(role.reminders ?? []), ...(role.remindersGlobal ?? [])],
  setup: Boolean(role.setup),
}));

export const roleById = new Map(roles.map((role) => [role.id, role]));

const rolesInTeamOrder = [...roles].sort(
  (a, b) => TEAM_ORDER.indexOf(a.team) - TEAM_ORDER.indexOf(b.team),
);

export function isResidentTeam(team: Team): team is ResidentTeam {
  return RESIDENT_TEAMS.some((resident) => resident === team);
}

export function getEditionRoles(edition: GameScript) {
  if (typeof edition === "object") {
    return edition.roleIds
      .map((id) => roleById.get(id))
      .filter((role): role is Role => role !== undefined);
  }
  return rolesInTeamOrder.filter((role) => role.edition === edition);
}

export function getRolesByTeam(edition: GameScript) {
  return getEditionRoles(edition).reduce<Record<Team, Role[]>>(
    (groups, role) => {
      groups[role.team].push(role);
      return groups;
    },
    {
      townsfolk: [],
      outsider: [],
      minion: [],
      demon: [],
      traveller: [],
      fabled: [],
      loric: [],
    },
  );
}

export function isTravellerRole(roleId: string | null) {
  return roleId !== null && roleById.get(roleId)?.team === "traveller";
}

export function getTravellerRoles(script?: GameScript) {
  return roles.filter(
    (role) =>
      role.team === "traveller" &&
      (typeof script === "object" ||
        editions.some((edition) => edition.id === role.edition)),
  );
}

export function getCrossEditionTravellerRoles(edition: GameScript) {
  const listed = new Set(getEditionRoles(edition).map((role) => role.id));
  return getTravellerRoles(edition).filter((role) => !listed.has(role.id));
}

export function getTravellerRoleGroups(edition: GameScript) {
  return [
    { label: "On this script", roles: getRolesByTeam(edition).traveller },
    { label: "Other scripts", roles: getCrossEditionTravellerRoles(edition) },
  ].filter((group) => group.roles.length > 0);
}

export function getDefaultAlignment(role: Role): Alignment {
  return role.team === "minion" || role.team === "demon" ? "evil" : "good";
}

export function getEdition(id: GameScript) {
  if (typeof id === "object")
    return { name: id.name, logoPath: "/assets/editions/custom.webp" };
  return editions.find((edition) => edition.id === id) ?? editions[0];
}

export function teamLabel(team: Team) {
  const labels: Record<Team, string> = {
    townsfolk: "Townsfolk",
    outsider: "Outsider",
    minion: "Minion",
    demon: "Demon",
    traveller: "Traveller",
    fabled: "Fabled",
    loric: "Loric",
  };

  return labels[team];
}
