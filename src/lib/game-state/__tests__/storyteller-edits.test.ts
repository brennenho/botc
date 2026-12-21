import { describe, expect, it } from "vitest";

import { roleById } from "@/lib/game-data";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { getReminderDefinition } from "@/lib/reminders";
import {
  assignSeatRole,
  createSeat,
  deletePlayer,
  deleteReminder,
  patchSeat,
  placeReminder,
  resetTokenPositions,
  setDemonBluff,
  setDemonBluffs,
  setPlayerPosition,
} from "../mutations";
import {
  applyEdit,
  createEdit,
  editSchema,
  patchForEdit,
} from "../storyteller-edits";

function game(): StorytellerSnapshot {
  const seats = Array.from({ length: 6 }, (_, i) => createSeat(i));
  const createdAt = seats[0]!.joinedAt;
  return {
    game: {
      joinCode: "ABC234",
      edition: "tb",
      phase: "setup",
      dayNumber: 1,
      version: 1,
      createdAt,
      updatedAt: createdAt,
    },
    seats,
    gameTokens: [],
    events: [],
  };
}

describe("offline storyteller edits", () => {
  it("restores the ghost vote for the next death even if another session spends it before revival", () => {
    const before = game();
    const seat = before.seats[0]!;
    seat.alive = false;
    const revival = createEdit(
      before,
      patchSeat(before, seat.id, { alive: true, ghostVoteAvailable: true }),
    );
    const vote = createEdit(
      before,
      patchSeat(before, seat.id, { ghostVoteAvailable: false }),
    );
    const latest = applyEdit(before, vote);
    expect(latest.seats[0]).toMatchObject({
      alive: false,
      ghostVoteAvailable: false,
    });

    const revived = applyEdit(latest, editSchema.parse(revival));
    expect(revived.seats[0]!.alive).toBe(true);

    const death = createEdit(
      revived,
      patchSeat(revived, seat.id, { alive: false }),
    );
    expect(applyEdit(revived, death).seats[0]).toMatchObject({
      alive: false,
      ghostVoteAvailable: true,
    });
  });

  it("replays a good Chef assignment over a competing evil Imp without reverting other changes", () => {
    const before = game();
    const seat = before.seats[0]!;
    const edit = createEdit(before, assignSeatRole(before, seat.id, "chef"));
    const latest = { ...before, ...assignSeatRole(before, seat.id, "imp") };
    latest.seats[0]!.alive = false;

    expect(applyEdit(latest, edit).seats[0]).toMatchObject({
      roleId: "chef",
      alignment: "good",
      alive: false,
    });
  });

  it("preserves an evil Traveller's alignment and status when replaying a stored role change", () => {
    const before = game();
    const seat = before.seats[0]!;
    seat.roleId = "thief";
    seat.isTraveller = true;
    seat.alignment = "evil";
    const edit = createEdit(
      before,
      assignSeatRole(before, seat.id, "bureaucrat"),
    );
    const restored = editSchema.parse(JSON.parse(JSON.stringify(edit)));
    const latest = { ...before, ...assignSeatRole(before, seat.id, "chef") };

    expect(applyEdit(latest, restored).seats[0]).toMatchObject({
      roleId: "bureaucrat",
      alignment: "evil",
      isTraveller: true,
    });
  });

  it("stores just the changes and protects a newly claimed seat from a stale rename or removal", () => {
    const before = game();
    const seat = before.seats[0]!;
    before.gameTokens = setPlayerPosition(before, seat.id, {
      x: 40,
      y: 60,
    }).gameTokens!;
    const remove = createEdit(before, deletePlayer(before, seat.id));
    const update = createEdit(before, {
      seats: before.seats.map((s) =>
        s === seat ? { ...s, playerName: "A", alive: false } : s,
      ),
    });
    expect(update.seats?.changed).toEqual([
      {
        id: seat.id,
        claimedByPlayer: false,
        fields: { playerName: "A", alive: false },
      },
    ]);
    const joined = { ...before };
    joined.seats = before.seats.map((s) =>
      s === seat
        ? { ...s, claimedByPlayer: true, playerName: "Maya", roleId: "chef" }
        : s,
    );
    expect(patchForEdit(joined, remove)).toEqual({});
    expect(applyEdit(joined, editSchema.parse(update)).seats[0]).toEqual({
      ...joined.seats[0],
      alive: false,
    });
    const removed = applyEdit(before, remove);
    expect(removed.gameTokens).toEqual([]);
    expect(removed.seats.map((s) => s.seatIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it("replays competing first drags by seat and keeps later moves and resets working", () => {
    const before = game();
    const seatId = before.seats[0]!.id;
    before.gameTokens = setDemonBluff(before, 0, "chef").gameTokens!;
    before.gameTokens = placeReminder(
      before,
      seatId,
      getReminderDefinition(null, "Custom"),
    ).gameTokens!;
    const drag = (id: string, x: number) =>
      setPlayerPosition(before, seatId, { x, y: 30 }, { createId: () => id });
    const first = drag("queued", 20);
    const local = { ...before, ...first };
    const move = setPlayerPosition(local, seatId, { x: 40, y: 60 });
    const reset = createEdit(local, resetTokenPositions(local));
    const other = { ...before, ...drag("competing", 80) };

    const retry = createEdit(before, first);
    const saved = applyEdit(other, retry);
    expect(saved.gameTokens).toEqual(first.gameTokens);
    expect(patchForEdit(saved, retry)).toEqual({});
    const moved = applyEdit(saved, createEdit(local, move));
    expect(moved.gameTokens).toEqual(move.gameTokens);
    expect(applyEdit(moved, reset).gameTokens).toEqual(before.gameTokens);
  });

  it("replays a competing first reminder on the chosen seat and keeps queued edits working", () => {
    const before = game();
    const target = before.seats[1]!.id;
    const other = before.seats[2]!.id;
    const poison = getReminderDefinition(roleById.get("poisoner")!, "Poisoned");
    const local = { ...before, ...placeReminder(before, target, poison) };
    const edit = createEdit(before, { gameTokens: local.gameTokens });
    const latest = { ...before, ...setDemonBluff(before, 0, "chef") };
    latest.gameTokens = setPlayerPosition(latest, target, {
      x: 20,
      y: 40,
    }).gameTokens!;
    latest.gameTokens = placeReminder(
      latest,
      target,
      getReminderDefinition(null, "Other"),
    ).gameTokens!;
    const competing = { ...latest, ...placeReminder(latest, other, poison) };

    const saved = applyEdit(competing, edit);
    const expected = placeReminder(latest, target, poison, {
      createId: () => local.gameTokens[0]!.id,
    });
    expect(saved.gameTokens).toEqual(expected.gameTokens);
    expect(patchForEdit(saved, edit)).toEqual({});
    const remove = createEdit(
      local,
      deleteReminder(local, local.gameTokens[0]!.id),
    );
    expect(applyEdit(saved, remove).gameTokens).toEqual(latest.gameTokens);
  });

  it("keeps both Safe copies until a retry must recycle the oldest eligible copy", () => {
    const before = game();
    const safe = getReminderDefinition(roleById.get("innkeeper")!, "Safe");
    const place = (state: StorytellerSnapshot, i: number) =>
      placeReminder(state, state.seats[i]!.id, safe);
    const first = { ...before, ...place(before, 0) };
    const second = applyEdit(first, createEdit(before, place(before, 1)));
    expect(second.gameTokens).toMatchObject([
      first.gameTokens[0],
      { seatId: before.seats[1]!.id, position: 1 },
    ]);
    const retry = applyEdit(second, createEdit(first, place(first, 2)));
    expect(
      [...retry.gameTokens].sort((a, b) => a.position - b.position),
    ).toMatchObject([
      { seatId: before.seats[2]!.id, position: 0 },
      second.gameTokens[1],
    ]);
  });

  it("leaves a recycled reminder in place if its target disappears", () => {
    const before = game();
    const target = before.seats[1]!.id;
    const reminder = getReminderDefinition(null, "Custom");
    before.gameTokens = placeReminder(
      before,
      before.seats[0]!.id,
      reminder,
    ).gameTokens!;
    const edit = createEdit(before, placeReminder(before, target, reminder));
    const latest = { ...before, ...deletePlayer(before, target) };
    expect(patchForEdit(latest, edit)).toEqual({});
  });

  it("replays a confirmed set as one edit and preserves unrelated tokens", () => {
    const before = game();
    const patch = setDemonBluffs(before, [
      { slot: 0, roleId: "chef" },
      { slot: 1, roleId: "empath" },
      { slot: 2, roleId: "monk" },
    ]);
    const edit = editSchema.parse(createEdit(before, patch));
    const latest = {
      ...before,
      ...setPlayerPosition(before, before.seats[0]!.id, { x: 20, y: 30 }),
    };
    const competing = { ...latest, ...setDemonBluff(latest, 1, "chef") };
    const result = applyEdit(competing, edit);
    expect(result.gameTokens).toEqual([
      ...latest.gameTokens,
      ...patch.gameTokens!,
    ]);
    expect(patchForEdit(result, edit)).toEqual({});
  });

  it("replays a stored bluff over a competing slot and role without disturbing other tokens", () => {
    const before = game();
    const edit = createEdit(before, setDemonBluff(before, 0, "chef"));
    const restored = editSchema.parse(JSON.parse(JSON.stringify(edit)));
    const local = applyEdit(before, edit);
    const clear = createEdit(local, setDemonBluff(local, 0, null));
    const latest = game();
    latest.gameTokens = setPlayerPosition(latest, latest.seats[0]!.id, {
      x: 40,
      y: 60,
    }).gameTokens!;
    latest.gameTokens = setDemonBluff(latest, 2, "monk").gameTokens!;
    const unaffected = latest.gameTokens;
    latest.gameTokens = setDemonBluff(latest, 0, "empath").gameTokens!;
    latest.gameTokens = setDemonBluff(latest, 1, "chef").gameTokens!;

    const result = applyEdit(latest, restored);
    expect(result.gameTokens).toEqual([...unaffected, ...local.gameTokens]);
    expect(patchForEdit(result, restored)).toEqual({});
    expect(applyEdit(result, clear).gameTokens).toEqual(unaffected);
  });

  it("keeps a new character in the old slot when replaying a bluff move", () => {
    const before = game();
    before.gameTokens = setDemonBluff(before, 0, "chef").gameTokens!;
    const move = createEdit(before, setDemonBluff(before, 1, "chef"));
    const latest = { ...before, ...setDemonBluff(before, 0, "monk") };
    expect(applyEdit(latest, move).gameTokens).toMatchObject([
      { position: 0, roleId: "monk" },
      { position: 1, roleId: "chef" },
    ]);
  });

  it("keeps other token changes and recognizes the same saved token after JSON key reordering", () => {
    const before = game();
    const move = createEdit(
      before,
      setPlayerPosition(before, before.seats[0]!.id, { x: 40, y: 60 }),
    );
    const bluff = createEdit(before, setDemonBluff(before, 0, "chef"));
    const current = applyEdit(before, bluff);
    const projected = applyEdit(current, editSchema.parse(move));
    expect(projected.gameTokens.map((t) => t.tokenType)).toEqual([
      "bluff",
      "custom",
    ]);
    projected.gameTokens[1] = {
      ...projected.gameTokens[1]!,
      metadata: { canvasPosition: { y: 60, x: 40 }, kind: "player-position" },
    };
    expect(patchForEdit(projected, move)).toEqual({});
    const clear = createEdit(current, setDemonBluff(current, 0, null));
    expect(applyEdit(projected, clear).gameTokens).toEqual([
      projected.gameTokens[1],
    ]);
  });

  it("distinguishes arrays from objects in token metadata", () => {
    const start = game();
    const token = setDemonBluff(start, 0, "chef").gameTokens![0]!;
    start.gameTokens = [{ ...token, metadata: { notes: [] } }];
    const updated = [{ ...token, metadata: { notes: {} } }];
    const edit = createEdit(start, { gameTokens: updated });
    expect(patchForEdit(start, edit).gameTokens).toEqual(updated);
  });

  it("keeps manual alignment as its own history-producing action", () => {
    const before = game();
    const setAlignment = {
      seatId: before.seats[0]!.id,
      alignment: "evil" as const,
    };
    const edit = editSchema.parse(createEdit(before, { setAlignment }));
    expect(patchForEdit(before, edit)).toEqual({ setAlignment });
    expect(patchForEdit(applyEdit(before, edit), edit)).toEqual({});
  });
});
