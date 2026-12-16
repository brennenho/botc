import { z } from "zod";

import { mutableSeat, mutableToken } from "@/lib/game-data/edit-schema";
import type {
  Seat,
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import { normalizeReminderOrders, normalizeSeatIndexes } from "./normalization";

const seatFields = mutableSeat
  .omit({ id: true, seatIndex: true, joinedAt: true, claimedByPlayer: true })
  .partial();
const editableFields = seatFields.keyof().options;
const seatIdentity = mutableSeat.pick({ id: true, claimedByPlayer: true });

// Persist only the fields that were actually edited. Replaying an old roster
// wholesale would overwrite names or remove seats claimed while offline.
export const editSchema = z.strictObject({
  phase: z.enum(["setup", "day", "night"]).optional(),
  dayNumber: z.number().int().positive().optional(),
  setAlignment: z
    .strictObject({
      seatId: z.string().uuid(),
      alignment: z.enum(["good", "evil"]),
    })
    .optional(),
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

function seatChanges(before: Seat, after: Seat) {
  const fields: z.infer<typeof seatFields> = {};
  for (const field of editableFields) {
    if (after[field] !== before[field])
      Object.assign(fields, { [field]: after[field] });
  }
  return fields;
}

// Postgres can return token metadata with different object key ordering.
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
  const { seats, gameTokens, ...edit } = patch;
  const result: StorytellerEdit = { ...edit };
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
      const fields = seatChanges(original, seat);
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
    const changed = gameTokens.filter((token) => {
      const original = previous.get(token.id);
      previous.delete(token.id);
      return !sameValue(original, token);
    });
    if (changed.length || previous.size)
      result.tokens = { changed, removed: [...previous.keys()] };
  }
  return result;
}

// A save may have landed even if its response was lost. An empty patch
// acknowledges it without advancing the version or repeating a history event.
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
  if (tokens || patch.seats) {
    const inventory = new Map(
      current.gameTokens.map((token) => [token.id, token]),
    );
    for (const id of tokens?.removed ?? []) inventory.delete(id);
    for (const token of tokens?.changed ?? []) inventory.set(token.id, token);
    const roster = patch.seats ?? current.seats;
    const next = normalizeReminderOrders(
      [...inventory.values()].filter(
        (token) => !token.seatId || roster.some((s) => s.id === token.seatId),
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

// A later edit may pass a temporarily unsavable one only if replaying it
// first leaves the same board. Keep event-producing actions in order.
export function replayOrder(
  server: StorytellerSnapshot,
  waiting: StorytellerEdit[],
  next: StorytellerEdit,
) {
  const changesPhase = (edit: StorytellerEdit) =>
    edit.phase !== undefined || edit.dayNumber !== undefined;
  if (changesPhase(next) && waiting.some(changesPhase)) return "wait";
  if (
    next.setAlignment &&
    waiting.some(
      (edit) => edit.setAlignment?.seatId === next.setAlignment?.seatId,
    )
  )
    return "wait";

  const intended = applyEdit(waiting.reduce(applyEdit, server), next);
  const first = applyEdit(server, next);
  if (sameValue(waiting.reduce(applyEdit, first), intended))
    return "independent";
  // A correction can replace a rejected value once its save succeeds.
  if (
    sameValue(first, intended) &&
    !waiting.some((edit) => changesPhase(edit) || edit.setAlignment)
  )
    return "replaces";
  return "wait";
}
