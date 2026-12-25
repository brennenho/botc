"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";

import { CharacterToken } from "@/components/grimoire/character-token";
import { CharacterSelectionDialog } from "@/components/storyteller/character-selection-dialog";
import { Button } from "@/components/ui/button";
import { roleById } from "@/lib/game-data";
import { RESIDENT_TEAMS } from "@/lib/game-data/constants";
import type { GameScript, GameToken } from "@/lib/game-data/types";
import type { DemonBluffChange } from "@/lib/game-state";
import { DEMON_BLUFF_SLOTS } from "@/lib/game-state/demon-bluffs";

type Slots = (string | null)[];

export function DemonBluffRack({
  bluffs,
  editionId,
  usedRoleIds,
  onConfirm,
}: {
  bluffs: GameToken[];
  editionId: GameScript;
  usedRoleIds: string[];
  onConfirm: (changes: DemonBluffChange[]) => void;
}) {
  const saved = DEMON_BLUFF_SLOTS.map(
    (slot) => bluffs.find((token) => token.position === slot)?.roleId ?? null,
  );
  const [draft, setDraft] = useState<{ initial: Slots; slots: Slots } | null>(
    null,
  );
  const slots = draft?.slots ?? saved;
  const selected = slots.filter((id) => id !== null);
  // Only submit changed slots so a refresh during selection keeps unrelated edits.
  const changes = slots.flatMap((roleId, slot) =>
    draft && draft.initial[slot] !== roleId ? [{ slot, roleId }] : [],
  );

  function toggle(roleId: string) {
    if (!draft) return;
    const removing = slots.includes(roleId);
    const index = slots.indexOf(removing ? roleId : null);
    if (index < 0) return;
    const next = [...slots];
    next[index] = removing ? null : roleId;
    setDraft({ ...draft, slots: next });
  }

  const names = bluffs.map((bluff) => bluff.label).join(", ");

  return (
    <>
      <button
        type="button"
        className="board-bluff-rack tactile-action"
        aria-label={names ? `Demon bluffs, ${names}` : "Demon bluffs"}
        aria-haspopup="dialog"
        onClick={() => setDraft({ initial: saved, slots: saved })}
      >
        <span className="board-token-heading">Demon bluffs</span>
        <span className="bluff-slots">
          {saved.map((id, slot) => {
            const role = id ? roleById.get(id) : undefined;
            return (
              <span key={slot} className="bluff-slot">
                {role ? (
                  <CharacterToken
                    role={role}
                    size="md"
                    className="tactile-surface"
                  />
                ) : (
                  <span className="empty-bluff tactile-surface">
                    <Plus className="size-4" aria-hidden="true" />
                  </span>
                )}
                <span className="bluff-caption"> {role?.name}</span>
              </span>
            );
          })}
        </span>
      </button>
      <CharacterSelectionDialog
        open={draft !== null}
        title="Choose Demon bluffs"
        closeLabel="Close Demon bluffs"
        editionId={editionId}
        teams={RESIDENT_TEAMS}
        selectionMode="bluffs"
        selectedRoleIds={selected}
        usedRoleIds={usedRoleIds}
        onOpenChange={(open) => !open && setDraft(null)}
        onSelect={toggle}
        footer={
          <>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <strong className="shrink-0 font-semibold" aria-live="polite">
                {selected.length} of {slots.length} selected
              </strong>
              {selected.map((id) => {
                const role = roleById.get(id);
                if (!role) return null;
                return (
                  <Button
                    key={id}
                    variant="secondary"
                    className="min-w-0 shrink gap-1 pr-2 pl-1 text-xs lg:text-sm"
                    aria-label={`Remove ${role.name}`}
                    onClick={() => toggle(id)}
                  >
                    <CharacterToken role={role} />
                    <span className="truncate max-md:hidden">{role.name}</span>
                    <X
                      className="size-3.5 shrink-0 text-[var(--ink-muted)]"
                      aria-hidden="true"
                    />
                  </Button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="quiet" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button
                disabled={!changes.length}
                onClick={() => {
                  onConfirm(changes);
                  setDraft(null);
                }}
              >
                Confirm
              </Button>
            </div>
          </>
        }
      />
    </>
  );
}
