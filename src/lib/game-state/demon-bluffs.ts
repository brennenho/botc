import { roleById } from "@/lib/game-data";
import type { GameToken } from "@/lib/game-data/types";

export const DEMON_BLUFF_SLOTS: readonly number[] = [0, 1, 2];

export function conflictsWithBluff(
  token: GameToken,
  slot: number,
  roleId: string | null,
) {
  return (
    token.tokenType === "bluff" &&
    (token.position === slot || (roleId !== null && token.roleId === roleId))
  );
}

// Keep the queued token's ID so later edits and clears still target it.
export function isDisplacedBluff(
  token: GameToken,
  changes: readonly GameToken[],
) {
  if (token.tokenType !== "bluff") return false;
  const { id, position, roleId } = token;
  return changes.some(
    (next) => next.id !== id && conflictsWithBluff(next, position, roleId),
  );
}

// Keep the first visible choice in each slot when reading older games.
export function reconcileDemonBluffs(tokens: readonly GameToken[]) {
  const bluffs: GameToken[] = [];
  return tokens.filter((token) => {
    if (token.tokenType !== "bluff") return true;
    const { position, roleId } = token;
    if (!roleId || !roleById.has(roleId)) return false;
    if (!DEMON_BLUFF_SLOTS.includes(position)) return false;
    if (bluffs.some((other) => conflictsWithBluff(other, position, roleId)))
      return false;
    bluffs.push(token);
    return true;
  });
}
