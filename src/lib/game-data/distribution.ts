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
  getLegionSetupIssue,
  getSetupRoleCopyLimit,
  getSetupSelectionTargetCounts,
} from "./setup";
import type { GameScript, GameToken, Seat, TeamCounts } from "./types";

function getTeamCountWarning(
  edition: GameScript,
  roles: readonly string[],
  actual: TeamCounts,
  target: TeamCounts | null,
) {
  if (!target) return null;
  const excess = RESIDENT_TEAMS.find((team) => actual[team] > target[team]);
  if (!excess) return null;

  // Custom setup rules that we don't model can change the team counts.
  if (typeof edition === "object") {
    if (edition.bootlegger?.length || edition.roleIds.includes("sentinel"))
      return null;
    for (const id of roles) {
      const role = roleById.get(id);
      if (
        role?.setup &&
        role.edition === "carousel" &&
        !["huntsman", "legion", "villageidiot"].includes(id)
      )
        return null;
    }
  }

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
  const targetTeamCounts = getSetupSelectionTargetCounts(
    residents,
    allRoles,
    drunkMarker || selectedRoleIds.includes(DRUNK_ROLE_ID),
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
  const complete = unassignedCount > 0 && dealtRoles.length === unassignedCount;
  const ready = complete && invalidRole === undefined;
  let issue = null;
  if (invalidRole) {
    issue = `Remove ${roleById.get(invalidRole)?.name ?? "the unavailable role"} from the selection.`;
  } else if (dealtRoles.length > unassignedCount) {
    issue = "Remove roles to match the remaining seats.";
  } else if (complete) {
    issue =
      getLegionSetupIssue(allRoles, residents) ??
      getTeamCountWarning(edition, allRoles, teamCounts, targetTeamCounts);
  }

  // A full bag can still contain the Townsfolk token that the Drunk draws.
  let canAddDrunkToFullBag = false;
  if (ready && allowed.has(DRUNK_ROLE_ID) && !copies.has(DRUNK_ROLE_ID)) {
    const withDrunk = [...allRoles, DRUNK_ROLE_ID];
    canAddDrunkToFullBag = !getTeamCountWarning(
      edition,
      withDrunk,
      { ...teamCounts, outsider: teamCounts.outsider + 1 },
      getSetupSelectionTargetCounts(residents, withDrunk),
    );
  }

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
    ready,
  };
}
