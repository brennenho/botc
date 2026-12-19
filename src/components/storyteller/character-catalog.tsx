"use client";

import { useId, useState } from "react";

import {
  CharacterOption,
  type ChangeCopies,
} from "@/components/storyteller/character-option";
import { CharacterTeamHeading } from "@/components/storyteller/character-team-heading";
import {
  getRolesByTeam,
  getTravellerRoleGroups,
  getSetupRoleCopyLimit,
  isResidentTeam,
  isTravellerRole,
  type GameScript,
  type Team,
  type Role,
} from "@/lib/game-data";
import type { getRoleDistribution } from "@/lib/game-data/distribution";
import type { Seat } from "@/lib/game-data/types";
import { DEMON_BLUFF_SLOTS } from "@/lib/game-state/demon-bluffs";
import { DRUNK_ROLE_ID } from "@/lib/setup-effects";
import { cn } from "@/lib/utils";

const teamHeadings: Record<Team, string> = {
  townsfolk: "Townsfolk",
  outsider: "Outsiders",
  minion: "Minions",
  demon: "Demons",
  traveller: "Travellers",
  fabled: "Fabled",
  loric: "Loric",
};

type CatalogSelection =
  | {
      selectionMode: "single";
      selectedRoleId: string | null;
      usedRoleIds: readonly string[];
      bluffRoleIds: readonly string[];
    }
  | {
      selectionMode: "bluffs";
      selectedRoleIds: string[];
      usedRoleIds: readonly string[];
    }
  | {
      selectionMode: "multiple";
      distribution: ReturnType<typeof getRoleDistribution>;
      seats: readonly Seat[];
      onChangeCopies: ChangeCopies;
    };

export type CharacterCatalogProps = CatalogSelection & {
  editionId: GameScript;
  teams: readonly Team[];
  onSelect: (roleId: string) => void;
};

export function CharacterCatalog({
  editionId,
  teams,
  onSelect,
  ...selection
}: CharacterCatalogProps) {
  const grouped = getRolesByTeam(editionId);
  const travellerContentId = useId();
  const [travellersOpen, setTravellersOpen] = useState(
    () =>
      selection.selectionMode === "single" &&
      isTravellerRole(selection.selectedRoleId),
  );

  function renderRole(role: Role) {
    if (selection.selectionMode === "single") {
      return (
        <CharacterOption
          key={role.id}
          role={role}
          selectionMode="single"
          selected={selection.selectedRoleId === role.id}
          inPlay={selection.usedRoleIds.includes(role.id)}
          bluff={selection.bluffRoleIds.includes(role.id)}
          onSelect={onSelect}
        />
      );
    }

    if (selection.selectionMode === "bluffs") {
      return (
        <CharacterOption
          key={role.id}
          role={role}
          selectionMode="multiple"
          selected={selection.selectedRoleIds.includes(role.id)}
          inPlay={selection.usedRoleIds.includes(role.id)}
          cannotAdd={
            selection.selectedRoleIds.length === DEMON_BLUFF_SLOTS.length
          }
          onSelect={onSelect}
        />
      );
    }

    const { distribution, seats, onChangeCopies } = selection;
    const totalCount = distribution.totalCopies.get(role.id) ?? 0;
    const fixedCount = distribution.fixedCopies.get(role.id) ?? 0;
    const copyLimit = getSetupRoleCopyLimit(role.id);
    let assignmentLabel: string | undefined;
    if (fixedCount > 0) {
      const names = seats
        .filter((seat) => seat.roleId === role.id)
        .map((seat) => seat.playerName);
      assignmentLabel = names.length
        ? `Assigned to ${names.join(", ")}`
        : "In setup";
    }
    const full = distribution.dealtRoles.length >= distribution.unassignedCount;
    const canAddDrunk =
      role.id === DRUNK_ROLE_ID && distribution.canAddDrunkToFullBag;
    const cannotAdd = totalCount >= copyLimit || (full && !canAddDrunk);
    return (
      <CharacterOption
        key={role.id}
        role={role}
        selectionMode="multiple"
        selected={totalCount > fixedCount}
        totalCount={totalCount}
        assignmentLabel={assignmentLabel}
        cannotAdd={cannotAdd}
        onSelect={onSelect}
        onChangeCopies={copyLimit > 1 ? onChangeCopies : undefined}
      />
    );
  }

  const distribution =
    selection.selectionMode === "multiple" ? selection.distribution : undefined;
  return (
    <div className="character-catalog">
      {teams.map((team) => {
        const isTraveller = team === "traveller";
        const roleGroups = isTraveller
          ? getTravellerRoleGroups(editionId)
          : [{ label: teamHeadings[team], roles: grouped[team] }];
        const teamCount =
          distribution && isResidentTeam(team)
            ? {
                selected: distribution.teamCounts[team],
                target: distribution.targetTeamCounts?.[team],
              }
            : undefined;

        return (
          <section
            key={team}
            className={cn(
              "token-team",
              `team-${team}`,
              isTraveller && "is-collapsible",
            )}
          >
            <CharacterTeamHeading
              label={teamHeadings[team]}
              count={teamCount}
              detail={
                isTraveller && distribution?.travellerCount
                  ? `${distribution.travellerCount} in setup`
                  : undefined
              }
              disclosure={
                isTraveller
                  ? {
                      expanded: travellersOpen,
                      contentId: travellerContentId,
                      onToggle: () => setTravellersOpen((open) => !open),
                    }
                  : undefined
              }
            />
            <div
              id={isTraveller ? travellerContentId : undefined}
              hidden={isTraveller && !travellersOpen}
            >
              {(!isTraveller || travellersOpen) &&
                roleGroups.map(({ label, roles }) => (
                  <div key={label}>
                    {isTraveller && (
                      <h4 className="traveller-script-label">{label}</h4>
                    )}
                    {roles.length === 0 && (
                      <p className="token-team-empty">No Matches</p>
                    )}
                    <div className="token-grid">{roles.map(renderRole)}</div>
                  </div>
                ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
