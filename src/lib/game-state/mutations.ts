import { getRoleDistribution } from "@/lib/game-data/distribution";
import {
  isTravellerRole,
  getDefaultAlignment,
  roleById,
} from "@/lib/game-data";
import { MAX_PLAYERS } from "@/lib/game-data/constants";
import type {
  GameToken,
  Seat,
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import {
  isPlayerPositionToken,
  PLAYER_POSITION_KIND,
  withReminderPlacement,
  type CanvasPosition,
  type ReminderPlacement,
} from "@/lib/grimoire-canvas";
import {
  findReminderToRecycle,
  getAnchoredReminders,
  getReminderCopyLimit,
  getRemindersForDefinition,
  reconcileReminderInventory,
  updateReminderPlacement,
  withReminderKey,
  type ReminderDefinition,
} from "@/lib/reminders";
import { createSetupRoleMetadata, DRUNK_ROLE_ID } from "@/lib/setup-effects";

import { conflictsWithBluff, DEMON_BLUFF_SLOTS } from "./demon-bluffs";
import {
  resolveGameStateFactories,
  type GameStateFactoryOverrides,
} from "./factories";
import {
  normalizeReminderOrders,
  normalizeSeatIndexes,
  reconcilePlayerPositions,
} from "./normalization";

type GameState = Pick<StorytellerSnapshot, "game" | "seats" | "gameTokens">;

export type MutableSeatPatch = Partial<
  Pick<Seat, "playerName" | "alignment" | "alive" | "ghostVoteAvailable">
>;

function roleState(seat: Seat, roleId: string | null) {
  const role = roleId ? roleById.get(roleId) : null;
  if (roleId && !role) return null;

  const isTraveller = role?.team === "traveller";
  return {
    roleId: role?.id ?? null,
    alignment:
      isTraveller && isTravellerRole(seat.roleId)
        ? seat.alignment
        : role
          ? getDefaultAlignment(role)
          : ("good" as const),
    isTraveller,
  };
}

export function createSeat(
  seatIndex: number,
  factories?: GameStateFactoryOverrides,
): Seat {
  const { createId, now } = resolveGameStateFactories(factories);
  return {
    id: createId(),
    seatIndex,
    playerName: `Player ${seatIndex + 1}`,
    claimedByPlayer: false,
    roleId: null,
    alignment: "good",
    alive: true,
    ghostVoteAvailable: true,
    isTraveller: false,
    joinedAt: now(),
  };
}

export function patchSeat(
  current: GameState,
  seatId: string,
  patch: MutableSeatPatch,
): StorytellerPatch {
  if (!current.seats.some((seat) => seat.id === seatId)) return {};

  return {
    seats: normalizeSeatIndexes(
      current.seats.map((seat) =>
        seat.id === seatId
          ? {
              ...seat,
              playerName: patch.playerName ?? seat.playerName,
              alignment: patch.alignment ?? seat.alignment,
              alive: patch.alive ?? seat.alive,
              ghostVoteAvailable:
                patch.ghostVoteAvailable ?? seat.ghostVoteAvailable,
            }
          : seat,
      ),
    ),
  };
}

export function assignSeatRole(
  current: GameState,
  seatId: string,
  roleId: string | null,
): StorytellerPatch {
  const targetSeat = current.seats.find((seat) => seat.id === seatId);
  if (!targetSeat) return {};
  const nextRoleState = roleState(targetSeat, roleId);
  if (!nextRoleState) return {};

  return {
    seats: normalizeSeatIndexes(
      current.seats.map((seat) =>
        seat.id === seatId ? { ...seat, ...nextRoleState } : seat,
      ),
    ),
  };
}

export type DemonBluffChange = { slot: number; roleId: string | null };

export function setDemonBluffs(
  current: GameState,
  changes: readonly DemonBluffChange[],
): StorytellerPatch {
  let { gameTokens } = current;
  for (const { slot, roleId } of changes) {
    const next = setDemonBluff({ ...current, gameTokens }, slot, roleId);
    if (!next.gameTokens) return {};
    gameTokens = next.gameTokens;
  }
  return { gameTokens };
}

export function setDemonBluff(
  current: GameState,
  slot: number,
  roleId: string | null,
  factories?: GameStateFactoryOverrides,
): StorytellerPatch {
  if (!DEMON_BLUFF_SLOTS.includes(slot)) return {};
  const role = roleId ? roleById.get(roleId) : null;
  if (roleId && !role) return {};

  const existingAtSlot = current.gameTokens.find(
    (token) => token.tokenType === "bluff" && token.position === slot,
  );
  const gameTokens = current.gameTokens.filter(
    (token) => !conflictsWithBluff(token, slot, roleId),
  );
  if (!role) return { gameTokens };

  const { createId } = resolveGameStateFactories(factories);
  return {
    gameTokens: [
      ...gameTokens,
      {
        id: existingAtSlot?.id ?? createId(),
        seatId: null,
        tokenType: "bluff",
        roleId: role.id,
        label: role.name,
        position: slot,
        metadata: {},
      },
    ],
  };
}

export function appendPlayer(
  current: GameState,
  factories?: GameStateFactoryOverrides,
): StorytellerPatch {
  if (current.seats.length >= MAX_PLAYERS) return {};

  const seats = normalizeSeatIndexes(current.seats);
  return {
    seats: [...seats, createSeat(seats.length, factories)],
  };
}

export function deletePlayer(
  current: GameState,
  seatId: string,
): StorytellerPatch {
  if (!current.seats.some((seat) => seat.id === seatId)) return {};
  return {
    seats: normalizeSeatIndexes(
      current.seats.filter((seat) => seat.id !== seatId),
    ),
    gameTokens: normalizeReminderOrders(
      current.gameTokens.filter((token) => token.seatId !== seatId),
    ),
  };
}

function shuffledRoleIds(roleIds: readonly string[], random: () => number) {
  const result = [...roleIds];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

export function dealRoles(
  current: GameState,
  rolePoolIds: readonly string[],
  factories?: GameStateFactoryOverrides,
): StorytellerPatch {
  const pool = getRoleDistribution(
    current.game.edition,
    current.seats,
    current.gameTokens,
    rolePoolIds,
  );
  if (!pool.ready) return {};
  const { createId, random } = resolveGameStateFactories(factories);
  const bag = shuffledRoleIds(pool.dealtRoles, random);
  const seats = current.seats.map((seat) => {
    if (seat.roleId) return seat;
    return { ...seat, ...roleState(seat, bag.pop()!) };
  });
  if (!rolePoolIds.includes(DRUNK_ROLE_ID)) return { seats };
  return {
    seats,
    gameTokens: [
      ...current.gameTokens,
      {
        id: createId(),
        seatId: null,
        tokenType: "custom",
        roleId: DRUNK_ROLE_ID,
        label: "Drunk Selected",
        position: current.gameTokens.length,
        metadata: createSetupRoleMetadata(),
      },
    ],
  };
}

export function clearRoleAssignments(current: GameState): StorytellerPatch {
  return {
    seats: normalizeSeatIndexes(
      current.seats.map((seat) => ({
        ...seat,
        roleId: null,
        isTraveller: false,
        alignment: "good",
      })),
    ),
    gameTokens: current.gameTokens.filter(
      (token) => token.tokenType === "bluff" || isPlayerPositionToken(token),
    ),
  };
}

export function placeReminder(
  current: GameState,
  seatId: string,
  definition: ReminderDefinition,
  factories?: GameStateFactoryOverrides,
): StorytellerPatch {
  if (!current.seats.some((seat) => seat.id === seatId)) return {};
  const gameTokens = reconcileReminderInventory(current.gameTokens);
  const reminderToRecycle = findReminderToRecycle(
    gameTokens,
    definition,
    seatId,
  );
  const supplyIsExhausted =
    getRemindersForDefinition(gameTokens, definition).length >=
    getReminderCopyLimit(definition);
  const inventoryChanged =
    gameTokens.length !== current.gameTokens.length ||
    gameTokens.some((token, index) => token !== current.gameTokens[index]);

  if (supplyIsExhausted) {
    if (!reminderToRecycle) {
      return inventoryChanged
        ? { gameTokens: normalizeReminderOrders(gameTokens) }
        : {};
    }

    const order = getAnchoredReminders(gameTokens, seatId).length;
    return {
      gameTokens: normalizeReminderOrders(
        updateReminderPlacement(
          gameTokens,
          reminderToRecycle.id,
          { mode: "anchored", order },
          seatId,
        ),
      ),
    };
  }

  const { createId } = resolveGameStateFactories(factories);
  const order = getAnchoredReminders(gameTokens, seatId).length;
  const reminder: GameToken = {
    id: createId(),
    seatId,
    tokenType: "reminder",
    roleId: definition.roleId,
    label: definition.label,
    position: gameTokens.length,
    metadata: withReminderPlacement(withReminderKey({}, definition.key), {
      mode: "anchored",
      order,
    }),
  };
  return {
    gameTokens: normalizeReminderOrders([...gameTokens, reminder]),
  };
}

export function deleteReminder(
  current: GameState,
  tokenId: string,
): StorytellerPatch {
  const reminder = current.gameTokens.find(
    (token) => token.id === tokenId && token.tokenType === "reminder",
  );
  if (!reminder) return {};
  return {
    gameTokens: normalizeReminderOrders(
      current.gameTokens.filter((token) => token.id !== tokenId),
    ),
  };
}

export function setPlayerPosition(
  current: GameState,
  seatId: string,
  position: CanvasPosition,
  factories?: GameStateFactoryOverrides,
): StorytellerPatch {
  if (!current.seats.some((seat) => seat.id === seatId)) return {};
  const gameTokens = reconcilePlayerPositions(current.gameTokens);
  const existing = gameTokens.find(
    (token) => isPlayerPositionToken(token) && token.seatId === seatId,
  );
  const { createId } = resolveGameStateFactories(factories);
  const positionToken: GameToken = {
    id: existing?.id ?? createId(),
    seatId,
    tokenType: "custom",
    roleId: null,
    label: "Player Position",
    position: existing?.position ?? gameTokens.length,
    metadata: {
      kind: PLAYER_POSITION_KIND,
      canvasPosition: position,
    },
  };
  return {
    gameTokens: existing
      ? gameTokens.map((token) =>
          token.id === existing.id ? positionToken : token,
        )
      : [...gameTokens, positionToken],
  };
}

export function setReminderPlacement(
  current: GameState,
  tokenId: string,
  placement: ReminderPlacement,
  seatId?: string,
): StorytellerPatch {
  if (seatId && !current.seats.some((seat) => seat.id === seatId)) return {};
  if (
    !current.gameTokens.some(
      (token) => token.id === tokenId && token.tokenType === "reminder",
    )
  ) {
    return {};
  }

  return {
    gameTokens: normalizeReminderOrders(
      updateReminderPlacement(current.gameTokens, tokenId, placement, seatId),
    ),
  };
}

export function resetTokenPositions(current: GameState): StorytellerPatch {
  const reminderOrders = new Map<string, number>();
  const gameTokens = current.gameTokens
    .filter((token) => !isPlayerPositionToken(token))
    .map((token) => {
      if (token.tokenType !== "reminder" || !token.seatId) return token;
      const order = reminderOrders.get(token.seatId) ?? 0;
      reminderOrders.set(token.seatId, order + 1);
      return {
        ...token,
        metadata: withReminderPlacement(token.metadata, {
          mode: "anchored" as const,
          order,
        }),
      };
    });

  return { gameTokens: normalizeReminderOrders(gameTokens) };
}
