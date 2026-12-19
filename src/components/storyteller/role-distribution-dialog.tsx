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
  const count = pool.dealtRoles.length;
  const total = pool.unassignedCount;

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
        <div className="pool-footer">
          <div className="pool-summary" aria-live="polite" aria-atomic="true">
            <strong>
              {total === 0 ? (
                "All players have a role."
              ) : (
                <>
                  <span aria-hidden="true">
                    {count} / {total} {total === 1 ? "token" : "tokens"}
                  </span>
                  <span className="sr-only">
                    {count} {count === 1 ? "token" : "tokens"} selected for{" "}
                    {total} unassigned {total === 1 ? "player" : "players"}
                  </span>
                </>
              )}
            </strong>
            {message && (
              <p
                className="pool-message"
                id={messageId}
                data-warning={pool.issue ? true : undefined}
              >
                <MessageIcon aria-hidden="true" size={15} />
                {message}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            {selectedRoleIds.length > 0 && (
              <Button
                type="button"
                variant="quiet"
                aria-label="Clear selection"
                className="px-2 text-[13px]"
                onClick={() => setSelectedRoleIds([])}
              >
                Clear
              </Button>
            )}
            <Button
              className="ml-auto"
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
          </div>
        </div>
      }
    />
  );
}
