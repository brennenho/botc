import { z } from "zod";

import {
  gameEditFields,
  mutableSeat,
  mutableToken,
} from "@/lib/game-data/edit-schema";
import { MAX_PLAYERS } from "@/lib/game-data/constants";
import type {
  GameToken,
  Seat,
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import {
  getReminderDefinitionForToken,
  getReminderForPlacement,
} from "@/lib/reminders";
import { isDisplacedBluff } from "./demon-bluffs";
import {
  normalizeReminderOrders,
  normalizeSeatIndexes,
  reconcilePlayerPositions,
} from "./normalization";

const seatFields = mutableSeat
  .omit({ id: true, seatIndex: true, joinedAt: true, claimedByPlayer: true })
  .partial();
const editableFields = seatFields.keyof().options;
const seatIdentity = mutableSeat.pick({ id: true, claimedByPlayer: true });

export const editSchema = z.strictObject({
  ...gameEditFields,
  seats: z
    .object({
      added: z.array(mutableSeat),
      removed: z.array(seatIdentity),
      changed: z.array(seatIdentity.extend({ fields: seatFields })),
    })
    .optional(),
  tokens: z
    .object({
      changed: z.array(mutableToken),
      removed: z.array(z.string().uuid()),
    })
    .optional(),
});
export type StorytellerEdit = z.infer<typeof editSchema>;

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([key, value]) =>
        Object.hasOwn(b, key) &&
        sameValue(value, (b as Record<string, unknown>)[key]),
    )
  );
}

export function createEdit(
  current: StorytellerSnapshot,
  patch: StorytellerPatch,
): StorytellerEdit {
  const { seats, gameTokens, ...changes } = patch;
  const result: StorytellerEdit = changes;
  if (seats) {
    const previous = new Map(current.seats.map((seat) => [seat.id, seat]));
    const added: Seat[] = [];
    const changed: NonNullable<StorytellerEdit["seats"]>["changed"] = [];
    for (const seat of seats) {
      const original = previous.get(seat.id);
      if (!original) {
        added.push(seat);
        continue;
      }
      previous.delete(seat.id);
      if (seat === original) continue;
      const fields: z.infer<typeof seatFields> = Object.fromEntries(
        editableFields
          .filter((field) => seat[field] !== original[field])
          .map((field) => [field, seat[field]]),
      );
      // A retry may replace a different character than the one we started with.
      if (seat.roleId !== original.roleId) {
        fields.alignment = seat.alignment;
        fields.isTraveller = seat.isTraveller;
      }
      // Another session may spend the vote before this revival is replayed.
      if (!original.alive && seat.alive) {
        fields.ghostVoteAvailable = seat.ghostVoteAvailable;
      }
      if (Object.keys(fields).length)
        changed.push({
          id: seat.id,
          claimedByPlayer: original.claimedByPlayer,
          fields,
        });
    }
    const removed = Array.from(
      previous.values(),
      ({ id, claimedByPlayer }) => ({ id, claimedByPlayer }),
    );
    if (added.length || changed.length || removed.length)
      result.seats = { added, changed, removed };
  }
  if (gameTokens) {
    const previous = new Map(
      current.gameTokens.map((token) => [token.id, token]),
    );
    const changed: GameToken[] = [];
    for (const token of gameTokens) {
      if (!sameValue(previous.get(token.id), token)) changed.push(token);
      previous.delete(token.id);
    }
    // A displaced bluff or a removed seat's tokens may still belong on the
    // latest board. Resolve those removals on replay.
    const removed = [...previous.values()]
      .filter(
        (token) =>
          !isDisplacedBluff(token, changed) &&
          !result.seats?.removed.some((seat) => seat.id === token.seatId),
      )
      .map((token) => token.id);
    if (changed.length || removed.length) result.tokens = { changed, removed };
  }
  return result;
}

export function patchForEdit(
  current: StorytellerSnapshot,
  edit: StorytellerEdit,
): StorytellerPatch {
  const patch: StorytellerPatch = {};
  const { phase, dayNumber, setAlignment, seats, tokens } = edit;
  if (setAlignment) {
    const seat = current.seats.find((s) => s.id === setAlignment.seatId);
    return seat && seat.alignment !== setAlignment.alignment
      ? { setAlignment }
      : {};
  }
  if (phase && phase !== current.game.phase) patch.phase = phase;
  if (dayNumber !== undefined && dayNumber !== current.game.dayNumber)
    patch.dayNumber = dayNumber;
  if (seats) {
    const roster = new Map(current.seats.map((s) => [s.id, s]));
    for (const { id, claimedByPlayer } of seats.removed) {
      if (claimedByPlayer || !roster.get(id)?.claimedByPlayer)
        roster.delete(id);
    }
    for (const seat of seats.added) {
      // Another tab may have filled the last seat while this edit was pending.
      if (roster.size >= MAX_PLAYERS) break;
      if (!roster.has(seat.id)) roster.set(seat.id, seat);
    }
    for (const { id, claimedByPlayer, fields } of seats.changed) {
      const seat = roster.get(id);
      if (!seat) continue;
      const next = { ...seat, ...fields };
      if (seat.claimedByPlayer && !claimedByPlayer)
        next.playerName = seat.playerName;
      roster.set(id, next);
    }
    const next = normalizeSeatIndexes([...roster.values()]);
    if (!sameValue(current.seats, next)) patch.seats = next;
  }
  if (tokens || (patch.seats && seats?.removed.length)) {
    const inventory = new Map(
      current.gameTokens.map((token) => [token.id, token]),
    );
    for (const id of tokens?.removed ?? []) inventory.delete(id);
    const changed = tokens?.changed ?? [];
    const seatIds = new Set(
      (patch.seats ?? current.seats).map((seat) => seat.id),
    );
    for (const token of changed) {
      if (token.tokenType !== "reminder" || !token.seatId) {
        inventory.set(token.id, token);
        continue;
      }
      if (!seatIds.has(token.seatId)) continue;
      // Another tab may have used the last copy. Recycle its slot, keeping
      // the queued ID so later moves and deletions still target this reminder.
      const copy =
        inventory.get(token.id) ??
        getReminderForPlacement(
          [...inventory.values()],
          getReminderDefinitionForToken(token),
          token.seatId,
        );
      if (!copy) continue;
      if (copy !== "new" && copy.id !== token.id) inventory.delete(copy.id);
      inventory.set(token.id, {
        ...token,
        position: copy === "new" ? inventory.size : copy.position,
      });
    }
    const next = normalizeReminderOrders(
      reconcilePlayerPositions([...inventory.values()], changed).filter(
        (token) =>
          (!token.seatId || seatIds.has(token.seatId)) &&
          !isDisplacedBluff(token, changed),
      ),
    );
    if (!sameValue(current.gameTokens, next)) patch.gameTokens = next;
  }
  return patch;
}

export function applyEdit(
  current: StorytellerSnapshot,
  edit: StorytellerEdit,
): StorytellerSnapshot {
  const patch = patchForEdit(current, edit);
  const { setAlignment } = patch;
  return {
    ...current,
    game: {
      ...current.game,
      phase: patch.phase ?? current.game.phase,
      dayNumber: patch.dayNumber ?? current.game.dayNumber,
    },
    seats: setAlignment
      ? current.seats.map((seat) =>
          seat.id === setAlignment.seatId
            ? { ...seat, alignment: setAlignment.alignment }
            : seat,
        )
      : (patch.seats ?? current.seats),
    gameTokens: patch.gameTokens ?? current.gameTokens,
  };
}

function changesPhase(edit: StorytellerEdit) {
  return edit.phase !== undefined || edit.dayNumber !== undefined;
}

export function replayOrder(
  server: StorytellerSnapshot,
  waiting: StorytellerEdit[],
  next: StorytellerEdit,
) {
  if (!waiting.length) return "independent";
  if (changesPhase(next) && waiting.some(changesPhase)) return "wait";
  if (
    next.setAlignment &&
    waiting.some(
      (edit) => edit.setAlignment?.seatId === next.setAlignment?.seatId,
    )
  )
    return "wait";

  // Independent edits produce the same board in either order.
  const intended = applyEdit(waiting.reduce(applyEdit, server), next);
  const first = applyEdit(server, next);
  if (sameValue(waiting.reduce(applyEdit, first), intended))
    return "independent";
  if (
    sameValue(first, intended) &&
    !waiting.some((edit) => changesPhase(edit) || edit.setAlignment)
  )
    return "replaces";
  return "wait";
}
