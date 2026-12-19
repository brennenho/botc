"use client";

import { Info, Shuffle, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";

import { CharacterSelectionDialog } from "@/components/storyteller/character-selection-dialog";
import { Button } from "@/components/ui/button";
import { ASSIGNABLE_TEAMS } from "@/lib/game-data/constants";
import { getRoleDistribution } from "@/lib/game-data/distribution";
import type { GameScript, GameToken, Seat } from "@/lib/game-data/types";

export function RoleDistributionDialog({
  editionId,
  seats,
  gameTokens,
  onOpenChange,
  onDistribute,
}: {
  editionId: GameScript;
  seats: Seat[];
  gameTokens: GameToken[];
  onOpenChange: (open: boolean) => void;
  onDistribute: (roleIds: string[]) => void;
}) {
  const messageId = useId();
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const pool = getRoleDistribution(
    editionId,
    seats,
    gameTokens,
    selectedRoleIds,
  );
  const message = pool.issue ?? pool.hint;
  const MessageIcon = pool.issue ? TriangleAlert : Info;

  function changeSelection(
    roleId: string,
    action: "toggle" | "add" | "remove",
  ) {
    setSelectedRoleIds((current) => {
      if (action === "remove")
        return current.filter((_, i) => i !== current.indexOf(roleId));
      if (action === "toggle" && current.includes(roleId))
        return current.filter((id) => id !== roleId);
      return [...current, roleId];
    });
  }

  return (
    <CharacterSelectionDialog
      open
      title="Distribute Roles"
      closeLabel="Close Role Distribution"
      editionId={editionId}
      teams={ASSIGNABLE_TEAMS}
      selectionMode="multiple"
      seats={seats}
      distribution={pool}
      onOpenChange={onOpenChange}
      onSelect={(id) => changeSelection(id, "toggle")}
      onChangeCopies={changeSelection}
      footer={
        <>
          <div className="pool-summary" aria-live="polite">
            {message && (
              <p
                className="pool-message"
                id={messageId}
                data-warning={pool.issue ? true : undefined}
              >
                <MessageIcon aria-hidden="true" size={16} />
                {message}
              </p>
            )}
            <div className="pool-summary-line">
              <strong>
                {pool.unassignedCount === 0
                  ? "All players have a role."
                  : `${pool.dealtRoles.length} selected for ${pool.unassignedCount} unassigned ${pool.unassignedCount === 1 ? "player" : "players"}`}
              </strong>
              {selectedRoleIds.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="quiet"
                  className="pool-clear-button"
                  onClick={() => setSelectedRoleIds([])}
                >
                  Clear selection
                </Button>
              )}
            </div>
          </div>
          <Button
            aria-describedby={message ? messageId : undefined}
            disabled={!pool.ready}
            onClick={() => {
              onDistribute(selectedRoleIds);
              onOpenChange(false);
            }}
          >
            <Shuffle className="size-4" />
            Distribute Roles
          </Button>
        </>
      }
    />
  );
}
