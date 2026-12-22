import { describe, expect, it } from "vitest";

import type { GameToken } from "@/lib/game-data/types";
import { createSeat } from "@/lib/game-state";
import {
  getBoardDrop,
  getGrimoireBoardLayout,
  getReminderPreviewPositions,
} from "@/lib/grimoire-board-layout";
import { PLAYER_POSITION_KIND } from "@/lib/grimoire-canvas";
import { updateReminderPlacement } from "@/lib/reminders";
import {
  getTownCircleLayout,
  STORYTELLER_BOARD_INSETS,
} from "@/lib/town-circle-layout";

const desktop = {
  seats: [
    createSeat(0, { createId: () => "north" }),
    createSeat(1, { createId: () => "south" }),
  ],
  boardSize: { width: 1200, height: 800 },
  compact: false,
  fittedLayout: null,
  redacted: false,
};

function reminder(id: string, seatId: string, order: number): GameToken {
  return {
    id,
    seatId,
    tokenType: "reminder",
    roleId: null,
    label: id,
    position: order,
    metadata: { placement: { mode: "anchored", order } },
  };
}

const free = {
  ...reminder("free", "north", 0),
  metadata: { canvasPosition: { x: 20, y: 40 } },
};
const movedPlayer: GameToken = {
  ...reminder("move", "north", 0),
  tokenType: "custom",
  metadata: { kind: PLAYER_POSITION_KIND, canvasPosition: { x: 20, y: 50 } },
};

describe("grimoire board layout", () => {
  it("keeps manual positions on desktop and follows seat order on compact boards", () => {
    const gameTokens = [movedPlayer, free, reminder("anchored", "north", 1)];
    const board = getGrimoireBoardLayout({ ...desktop, gameTokens });
    expect(board.players[0]?.position).toEqual({ x: 20, y: 50 });
    expect(board.reminderPositions.get("free")).toEqual({ x: 20, y: 40 });
    expect(board.reminderPositions.get("anchored")?.y).toBeCloseTo(50);

    const fittedLayout = {
      positions: [
        { x: 50, y: 20 },
        { x: 50, y: 80 },
      ],
      tokenSize: 60,
      density: "compact" as const,
    };
    const fitted = getGrimoireBoardLayout({
      ...desktop,
      gameTokens,
      fittedLayout,
    });
    expect(fitted.players.map(({ position }) => position)).toEqual([
      { x: 20, y: 50 },
      { x: 50, y: 80 },
    ]);
    expect(fitted.reminderPositions.get("free")).toEqual({ x: 20, y: 40 });

    const compact = getGrimoireBoardLayout({
      ...desktop,
      seats: [...desktop.seats].reverse(),
      gameTokens,
      boardSize: { width: 390, height: 660 },
      compact: true,
      fittedLayout,
    });
    expect(compact.players.map(({ position }) => position.y)).toEqual([80, 20]);
    expect(compact.reminderPositions.get("free")?.x).toBeGreaterThan(50);
    expect(compact.reminderPositions.get("anchored")?.x).toBeLessThan(50);
    expect(free.metadata.canvasPosition).toEqual({ x: 20, y: 40 });
  });

  it.each([
    [844, 390, 20, 1, 11],
    [844, 390, 20, 5, 6],
    [812, 375, 15, 1, 8],
    [740, 360, 11, 1, 6],
  ])(
    "separates reminders at %i × %i with %i players on seats %i and %i",
    (width, height, count, first, second) => {
      const boardSize = { width, height };
      const seats = Array.from({ length: count }, (_, i) =>
        createSeat(i, { createId: () => String(i + 1) }),
      );
      const board = getGrimoireBoardLayout({
        seats,
        gameTokens: [
          reminder("a", String(first), 0),
          reminder("b", String(second), 0),
        ],
        redacted: false,
        compact: true,
        boardSize,
        fittedLayout: getTownCircleLayout({
          boardSize,
          seatCount: seats.length,
          insets: STORYTELLER_BOARD_INSETS,
        }),
      });
      const a = board.reminderPositions.get("a")!;
      const b = board.reminderPositions.get("b")!;
      expect(
        Math.hypot(((a.x - b.x) * width) / 100, ((a.y - b.y) * height) / 100),
      ).toBeGreaterThanOrEqual(board.geometry.reminderSize);
    },
  );

  it("breaks tied anchor orders by token position without changing render order", () => {
    const gameTokens = [
      { ...reminder("later", "north", 0), position: 1 },
      reminder("first", "north", 0),
    ];
    const board = getGrimoireBoardLayout({ ...desktop, gameTokens });
    expect(board.reminders.map(({ token }) => token.id)).toEqual([
      "later",
      "first",
    ]);
    expect(board.reminderPositions.get("first")?.x).toBeGreaterThan(50);
    expect(board.reminderPositions.get("later")?.x).toBeLessThan(50);
  });

  it("omits reminders for missing seats and hides all reminders when redacted", () => {
    const gameTokens = [free, reminder("missing", "gone", 1), movedPlayer];
    const board = getGrimoireBoardLayout({ ...desktop, gameTokens });
    expect(board.reminders.map(({ token }) => token.id)).toEqual(["free"]);
    const hidden = getGrimoireBoardLayout({
      ...desktop,
      gameTokens,
      redacted: true,
    });
    expect(hidden.players[0]?.position).toEqual(board.players[0]?.position);
    expect(hidden.reminders).toEqual([]);
    expect(getBoardDrop(hidden, "reminder:free", { x: 0, y: 0 })).toBeNull();
  });
});

describe("grimoire drags", () => {
  it("follows the live player with anchored reminders and reserves label space on drop", () => {
    const board = getGrimoireBoardLayout({
      ...desktop,
      gameTokens: [reminder("a", "north", 0), free],
    });
    const drop = getBoardDrop(board, "player:north", { x: 0, y: 720 });
    expect(drop).toMatchObject({
      dragPosition: { x: 50, y: 105 },
      position: { x: 50, y: 87 },
    });
    const preview = getReminderPreviewPositions(board, drop);
    // The arc flips inward when the player crosses the center of the board.
    const offset = board.reminderPositions.get("a")!.y - 15;
    expect(offset).toBeGreaterThan(0);
    expect(preview.get("a")?.y).toBeCloseTo(105 - offset);
    expect(preview.has("free")).toBe(false);
  });

  it("clamps a free drop to the reminder's own padding without reflowing a stack", () => {
    const board = getGrimoireBoardLayout({ ...desktop, gameTokens: [free] });
    const drop = getBoardDrop(board, "reminder:free", { x: 1200, y: -800 })!;
    const padding = board.geometry.reminderSize / 2 + 8;
    expect(drop.snapTarget).toBeNull();
    expect(
      ((100 - drop.position.x) / 100) * desktop.boardSize.width,
    ).toBeCloseTo(padding);
    expect((drop.position.y / 100) * desktop.boardSize.height).toBeCloseTo(
      padding,
    );
    expect(getReminderPreviewPositions(board, drop).size).toBe(0);
  });

  it.each([
    { seatId: "north", order: 1 },
    { seatId: "south", order: 0 },
  ])(
    "previews the committed positions when moving to $seatId slot $order",
    ({ seatId, order }) => {
      const gameTokens = [
        reminder("b", "north", 1),
        reminder("a", "north", 0),
        reminder("c", "south", 0),
      ];
      const board = getGrimoireBoardLayout({ ...desktop, gameTokens });
      const committed = getGrimoireBoardLayout({
        ...desktop,
        gameTokens: updateReminderPlacement(
          gameTokens,
          "a",
          { mode: "anchored", order },
          seatId,
        ),
      });
      const start = board.reminderPositions.get("a")!;
      const end = committed.reminderPositions.get("a")!;
      const drop = getBoardDrop(board, "reminder:a", {
        x: ((end.x - start.x) / 100) * desktop.boardSize.width,
        y: ((end.y - start.y) / 100) * desktop.boardSize.height,
      });
      expect(drop?.snapTarget).toMatchObject({ seatId, order, position: end });
      const preview = getReminderPreviewPositions(board, drop);
      expect(preview.has("a")).toBe(false);
      expect(preview.get("b")).toEqual(committed.reminderPositions.get("b"));
      if (seatId === "south") {
        expect(preview.get("c")).toEqual(committed.reminderPositions.get("c"));
      } else {
        expect(preview.has("c")).toBe(false);
      }
    },
  );
});
