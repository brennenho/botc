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

// Keep the first visible choice in each slot when reading older games.
export function reconcileDemonBluffs(tokens: readonly GameToken[]) {
  const bluffs: GameToken[] = [];
  return tokens.filter((token) => {
    if (token.tokenType !== "bluff") return true;
    if (
      !token.roleId ||
      !roleById.has(token.roleId) ||
      !DEMON_BLUFF_SLOTS.includes(token.position) ||
      bluffs.some((other) =>
        conflictsWithBluff(other, token.position, token.roleId),
      )
    )
      return false;
    bluffs.push(token);
    return true;
  });
}
