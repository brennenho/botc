import { DRUNK_ROLE_ID, getSetupRoleIds } from "@/lib/setup-effects";

import {
  getEditionRoles,
  getTravellerRoles,
  isResidentTeam,
  isTravellerRole,
  roleById,
  teamLabel,
} from "./catalog";
import { RESIDENT_TEAMS } from "./constants";
import {
  countRoleCopies,
  getClosestTeamCounts,
  getLegionSetupIssue,
  getSetupCountOptions,
  getSetupRoleCopyLimit,
} from "./setup";
import type { GameScript, GameToken, Seat, TeamCounts } from "./types";

function hasUnknownSetupRules(edition: GameScript, roles: readonly string[]) {
  if (typeof edition !== "object") return false;
  if (edition.bootlegger?.length || edition.roleIds.includes("sentinel"))
    return true;
  return roles.some((id) => {
    const role = roleById.get(id);
    return (
      role?.setup &&
      role.edition === "carousel" &&
      !["huntsman", "legion", "villageidiot"].includes(id)
    );
  });
}

function getTeamCountWarning(
  roles: readonly string[],
  actual: TeamCounts,
  target: TeamCounts | null,
) {
  if (!target) return null;
  const excess = RESIDENT_TEAMS.find((team) => actual[team] > target[team]);
  if (!excess) return null;

  if (target.outsider === 0 && roles.includes(DRUNK_ROLE_ID))
    return "This setup normally has no Outsiders. The Drunk counts as one, even with a Townsfolk token.";

  return `The usual ${teamLabel(excess)} count is ${target[excess]}. You have ${actual[excess]}.`;
}

export function getRoleDistribution(
  edition: GameScript,
  seats: readonly Seat[],
  gameTokens: readonly GameToken[],
  selectedRoleIds: readonly string[],
) {
  const assigned = seats.flatMap((seat) => (seat.roleId ? [seat.roleId] : []));
  const unassignedCount = seats.length - assigned.length;
  const drunkMarker =
    getSetupRoleIds(gameTokens).includes(DRUNK_ROLE_ID) &&
    !assigned.includes(DRUNK_ROLE_ID);
  const fixedRoles = drunkMarker ? [...assigned, DRUNK_ROLE_ID] : assigned;
  const allRoles = [...fixedRoles, ...selectedRoleIds];
  const travellerCount = allRoles.filter(isTravellerRole).length;
  const residents = seats.length - travellerCount;
  const dealtRoles = selectedRoleIds.filter((id) => id !== DRUNK_ROLE_ID);
  const teamCounts: TeamCounts = {
    townsfolk: 0,
    outsider: 0,
    minion: 0,
    demon: 0,
  };
  for (const id of allRoles) {
    const role = roleById.get(id);
    if (role && isResidentTeam(role.team)) teamCounts[role.team]++;
  }

  // The Drunk counts as an Outsider in the setup but draws a Townsfolk token.
  const drunkSelected = selectedRoleIds.includes(DRUNK_ROLE_ID);
  const setups = getSetupCountOptions(residents, allRoles);
  const targets =
    drunkMarker || drunkSelected
      ? setups.map((mix) => ({ ...mix, townsfolk: mix.townsfolk + 1 }))
      : setups;
  const targetTeamCounts = getClosestTeamCounts(targets, teamCounts);
  const standardTarget = hasUnknownSetupRules(edition, allRoles)
    ? null
    : targetTeamCounts;
  const matchesSetup = (counts: TeamCounts) =>
    setups.some((option) =>
      RESIDENT_TEAMS.every((team) => counts[team] === option[team]),
    );

  const allowed = new Set(
    [
      ...getEditionRoles(edition).filter((role) => isResidentTeam(role.team)),
      ...getTravellerRoles(edition),
    ].map((role) => role.id),
  );
  const copies = countRoleCopies(allRoles);
  const invalidRole = selectedRoleIds.find(
    (id) =>
      !allowed.has(id) || (copies.get(id) ?? 0) > getSetupRoleCopyLimit(id),
  );
  const remaining = unassignedCount - dealtRoles.length;
  const ready =
    unassignedCount > 0 && remaining === 0 && invalidRole === undefined;

  let issue = null;
  let hint = null;
  if (invalidRole !== undefined) {
    issue = `Remove ${roleById.get(invalidRole)?.name ?? "the unavailable role"} from the selection.`;
  } else if (remaining < 0) {
    issue = "Remove roles to match the remaining seats.";
  } else if (ready) {
    issue =
      getLegionSetupIssue(allRoles, residents) ??
      getTeamCountWarning(allRoles, teamCounts, standardTarget);
  } else if (
    remaining === 1 &&
    drunkSelected &&
    standardTarget &&
    matchesSetup(teamCounts)
  ) {
    hint =
      "Select one more Townsfolk. The Drunk will secretly receive one of the Townsfolk tokens.";
  }

  // In a full bag, one of the selected Townsfolk can be the Drunk.
  const canAddDrunkToFullBag =
    ready &&
    allowed.has(DRUNK_ROLE_ID) &&
    !copies.has(DRUNK_ROLE_ID) &&
    (!standardTarget ||
      matchesSetup({
        ...teamCounts,
        townsfolk: teamCounts.townsfolk - 1,
        outsider: teamCounts.outsider + 1,
      }));

  return {
    totalCopies: copies,
    fixedCopies: countRoleCopies(fixedRoles),
    teamCounts,
    travellerCount,
    targetTeamCounts,
    unassignedCount,
    dealtRoles,
    canAddDrunkToFullBag,
    issue,
    hint,
    ready,
  };
}
