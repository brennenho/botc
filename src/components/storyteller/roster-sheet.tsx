"use client";

import { Orbit, Plus, Shuffle, X } from "lucide-react";
import { useState } from "react";

import { RemovePlayerButton } from "@/components/storyteller/remove-player-button";
import { RoleDistributionDialog } from "@/components/storyteller/role-distribution-dialog";
import { TokenIcon } from "@/components/storyteller/token-icon";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import {
  getSetupAssessment,
  isTravellerRole,
  roleById,
  teamLabel,
  type TeamCounts,
} from "@/lib/game-data";
import { MAX_PLAYERS } from "@/lib/game-data/constants";
import type { GameScript, GameToken, Seat } from "@/lib/game-data/types";
import { isSetupRoleToken } from "@/lib/setup-effects";
import { cn } from "@/lib/utils";

export function RosterPanel({
  shortcutsEnabled,
  editionId,
  seats,
  gameTokens,
  onClose,
  onSelectSeat,
  onChooseRole,
  onClearRole,
  onRemovePlayer,
  onRename,
  onAddPlayer,
  onDistributeRoles,
  onClearAssignments,
  onArrangeCircle,
}: {
  shortcutsEnabled: boolean;
  editionId: GameScript;
  seats: Seat[];
  gameTokens: GameToken[];
  onClose: () => void;
  onSelectSeat: (seatId: string) => void;
  onChooseRole: (seatId: string) => void;
  onClearRole: (seatId: string) => void;
  onRemovePlayer: (seatId: string) => void;
  onRename: (seatId: string, name: string) => void;
  onAddPlayer: () => void;
  onDistributeRoles: (roleIds: string[]) => void;
  onClearAssignments: () => void;
  onArrangeCircle: () => void;
}) {
  const [distributionOpen, setDistributionOpen] = useState(false);
  const canAddPlayer = seats.length < MAX_PLAYERS;
  const unassigned = seats.find((seat) => !seat.roleId);
  const assessment = getSetupAssessment(seats, gameTokens);
  const residentCount = seats.filter(
    (seat) => !isTravellerRole(seat.roleId),
  ).length;

  useKeyboardShortcuts(
    [
      {
        id: "add-player",
        key: "a",
        enabled: canAddPlayer,
        onTrigger: onAddPlayer,
      },
      {
        id: "open-role-distribution",
        key: "d",
        allowInModal: true,
        onTrigger: () => setDistributionOpen((current) => !current),
      },
    ],
    shortcutsEnabled,
  );

  const setupIssue =
    assessment.assignedCount === residentCount && !assessment.legal
      ? assessment.warnings[0]
      : null;

  return (
    <>
      {assessment.expected && (
        <RosterTeamCounts
          actual={assessment.actual}
          expected={assessment.expected}
        />
      )}
      {setupIssue && <p className="roster-setup-issue">{setupIssue}</p>}

      <div className="roster-list">
        {seats.map((seat, index) => {
          const role = seat.roleId ? roleById.get(seat.roleId) : null;
          const seatType = seat.claimedByPlayer
            ? "Online Player"
            : "Local Seat";
          const roleAction = role
            ? `Change ${seat.playerName}'s Character`
            : `Assign ${seat.playerName}`;
          return (
            <div key={seat.id} className="roster-row">
              <Tooltip content={seatType} side="right">
                <button
                  type="button"
                  className={cn(
                    "roster-seat-number",
                    seat.claimedByPlayer && "is-online-player",
                  )}
                  aria-label={`Seat ${index + 1}, ${seatType}`}
                  onClick={() => {
                    onSelectSeat(seat.id);
                    onClose();
                  }}
                >
                  {index + 1}
                </button>
              </Tooltip>
              <Input
                key={`${seat.id}-${seat.playerName}`}
                variant="inline"
                defaultValue={seat.playerName}
                maxLength={40}
                aria-label={`Name for seat ${index + 1}`}
                className="h-9 min-w-0"
                onBlur={(event) => {
                  const name = event.target.value.trim();
                  if (name && name !== seat.playerName) onRename(seat.id, name);
                }}
              />
              <div className="roster-role-control">
                <Tooltip content={roleAction}>
                  <button
                    type="button"
                    className={cn("roster-role", !role && "is-empty")}
                    aria-label={
                      role ? `${role.name}, ${roleAction}` : roleAction
                    }
                    aria-haspopup="dialog"
                    data-guide-target={
                      seat === (unassigned ?? seats[0]) ? "players" : undefined
                    }
                    onClick={() => onChooseRole(seat.id)}
                  >
                    {role ? (
                      <TokenIcon role={role} />
                    ) : (
                      <span
                        className="token-icon token-icon-sm"
                        aria-hidden="true"
                      >
                        <Plus />
                      </span>
                    )}
                    <span>{role?.name ?? "Assign"}</span>
                  </button>
                </Tooltip>
                {role && (
                  <IconButton
                    label={`Clear ${seat.playerName}'s assignment`}
                    size="sm"
                    variant="quiet"
                    tooltipSide="left"
                    className="roster-role-clear"
                    onClick={() => onClearRole(seat.id)}
                  >
                    <X className="size-3" />
                  </IconButton>
                )}
              </div>
              <RemovePlayerButton
                playerName={seat.playerName}
                display="icon"
                className="roster-remove-player"
                onRemove={() => onRemovePlayer(seat.id)}
              />
            </div>
          );
        })}
      </div>

      <footer className="sheet-footer roster-sheet-footer">
        <Tooltip content="Distribute Roles" shortcuts={["D"]} shortcutSize="sm">
          <Button
            aria-keyshortcuts="D"
            aria-haspopup="dialog"
            data-guide-target={unassigned ? "players" : undefined}
            onClick={() => setDistributionOpen(true)}
          >
            <Shuffle className="size-4" />
            Distribute Roles
          </Button>
        </Tooltip>
        <Tooltip content="Add Player" shortcuts={["A"]} shortcutSize="sm">
          <Button
            variant="secondary"
            aria-keyshortcuts="A"
            data-guide-target={seats.length ? undefined : "players"}
            disabled={!canAddPlayer}
            onClick={onAddPlayer}
          >
            <Plus className="size-4" />
            Add Player
          </Button>
        </Tooltip>
        <Button size="sm" variant="quiet" onClick={onArrangeCircle}>
          <Orbit aria-hidden="true" className="size-4" />
          Reset Token Positions
        </Button>
        <Button
          size="sm"
          variant="quiet"
          className="roster-clear-assignments"
          disabled={
            !seats.some((seat) => seat.roleId) &&
            !gameTokens.some(isSetupRoleToken)
          }
          onClick={onClearAssignments}
        >
          <X aria-hidden="true" className="size-4" />
          Clear All
        </Button>
      </footer>
      {distributionOpen && (
        <RoleDistributionDialog
          open
          editionId={editionId}
          seats={seats}
          gameTokens={gameTokens}
          onOpenChange={setDistributionOpen}
          onDistribute={onDistributeRoles}
        />
      )}
    </>
  );
}

function RosterTeamCounts({
  actual,
  expected,
}: {
  actual: TeamCounts;
  expected: TeamCounts;
}) {
  const teams = ["townsfolk", "outsider", "minion", "demon"] as const;
  return (
    <dl className="roster-team-counts" aria-label="Characters assigned by team">
      {teams.map((team) => {
        const count = expected[team];
        if (!count) return null;
        const plural = team !== "townsfolk" && count !== 1;
        return (
          <div key={team} className={`team-${team}`}>
            <dt>
              {teamLabel(team)}
              {plural && "s"}
            </dt>
            <dd>
              <strong>{actual[team]}</strong>
              <span aria-hidden="true">/</span>
              <span className="sr-only"> of </span>
              {count}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
