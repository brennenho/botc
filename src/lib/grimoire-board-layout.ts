import type { GameToken, Seat } from "@/lib/game-data/types";
import {
  clampCanvasPosition,
  getGrimoirePlayerTokenSize,
  getDefaultPlayerPosition,
  getStoredPlayerPosition,
  readReminderPlacement,
  type CanvasPosition,
} from "@/lib/grimoire-canvas";
import {
  findReminderSnapTarget,
  getReminderSlotPositions,
  type ReminderLayoutOptions,
  type ReminderSnapTarget,
} from "@/lib/reminder-layout";
import type {
  TownCircleBoardSize,
  TownCircleLayout,
} from "@/lib/town-circle-layout";

type BoardReminder = {
  token: GameToken;
  seat: Seat;
  anchoredOrder: number | null;
};

type BoardPlayer = {
  seat: Seat;
  position: CanvasPosition;
  stack: BoardReminder[];
};

function positionStack(
  positions: Map<string, CanvasPosition>,
  geometry: ReminderLayoutOptions,
  { position, stack }: BoardPlayer,
  target?: ReminderSnapTarget,
) {
  const slots =
    target?.slots ??
    getReminderSlotPositions({
      ...geometry,
      playerPosition: position,
      count: stack.length,
    });
  stack.forEach(({ token }, index) => {
    // Leave the snap slot open for the dragged reminder.
    const slot = slots[target && index >= target.order ? index + 1 : index];
    if (slot) positions.set(token.id, slot);
  });
}

export function getGrimoireBoardLayout({
  seats,
  gameTokens,
  redacted,
  boardSize,
  compact,
  fittedLayout,
}: {
  seats: Seat[];
  gameTokens: GameToken[];
  redacted: boolean;
  boardSize: TownCircleBoardSize;
  compact: boolean;
  fittedLayout: TownCircleLayout | null;
}) {
  const defaultSize = getGrimoirePlayerTokenSize(seats.length);
  const playerSize = fittedLayout
    ? Math.min(fittedLayout.tokenSize, defaultSize)
    : defaultSize;
  const reminderSize = compact
    ? Math.max(38, Math.min(54, playerSize * 0.72))
    : Math.max(60, Math.min(72, playerSize * 0.64));
  const geometry = {
    boardSize,
    // Only even seat counts have reminders directly opposite one another.
    staggerRows:
      fittedLayout?.density === "dense" &&
      boardSize.width > boardSize.height &&
      seats.length % 2 === 0,
    playerSize,
    reminderSize,
    clearance: Math.max(10, playerSize * 0.1),
    gap: Math.max(6, reminderSize * 0.1),
  };
  const fittedPositions =
    fittedLayout &&
    new Map(
      [...seats]
        .sort((a, b) => a.seatIndex - b.seatIndex)
        .map((seat, index) => [seat.id, fittedLayout.positions[index]]),
    );
  const players: BoardPlayer[] = seats.map((seat, index) => ({
    seat,
    position:
      (compact ? null : getStoredPlayerPosition(gameTokens, seat.id)) ??
      fittedPositions?.get(seat.id) ??
      getDefaultPlayerPosition(index, seats.length),
    stack: [],
  }));
  const bySeat = new Map(players.map((player) => [player.seat.id, player]));
  const reminders: BoardReminder[] = [];
  const reminderPositions = new Map<string, CanvasPosition>();

  // Keep render order independent of the order within each player's stack.
  for (const token of redacted ? [] : gameTokens) {
    if (token.tokenType !== "reminder" || !token.seatId) continue;
    const player = bySeat.get(token.seatId);
    if (!player) continue;
    const placement = readReminderPlacement(token);
    const reminder = {
      token,
      seat: player.seat,
      anchoredOrder: placement.mode === "anchored" ? placement.order : null,
    };
    reminders.push(reminder);
    if (!compact && placement.mode === "free") {
      reminderPositions.set(token.id, placement.canvasPosition);
    } else {
      player.stack.push(reminder);
    }
  }

  for (const player of players) {
    if (!player.stack.length) continue;
    player.stack.sort(
      (a, b) =>
        (a.anchoredOrder ?? 0) - (b.anchoredOrder ?? 0) ||
        a.token.position - b.token.position,
    );
    positionStack(reminderPositions, geometry, player);
  }

  return { geometry, players, reminders, reminderPositions };
}

type BoardLayout = ReturnType<typeof getGrimoireBoardLayout>;

export function getBoardDrop(
  { geometry, players, reminders, reminderPositions }: BoardLayout,
  activeId: string,
  delta: CanvasPosition,
) {
  const [kind, id] = activeId.split(":");
  if (!id) return null;
  const player =
    kind === "player" ? players.find(({ seat }) => seat.id === id) : null;
  const origin =
    kind === "reminder" ? reminderPositions.get(id) : player?.position;
  if (!origin) return null;

  const { boardSize, playerSize, reminderSize } = geometry;
  const dragPosition = {
    x: origin.x + (delta.x / boardSize.width) * 100,
    y: origin.y + (delta.y / boardSize.height) * 100,
  };
  const radius = (player ? playerSize : reminderSize) / 2;
  const position = clampCanvasPosition(
    dragPosition,
    ((radius + 8) / boardSize.width) * 100,
    ((radius + (player ? 48 : 8)) / boardSize.height) * 100,
  );

  if (player) {
    return {
      kind: "player" as const,
      player,
      position,
      dragPosition,
      snapTarget: null,
    };
  }

  const reminder = reminders.find(({ token }) => token.id === id);
  if (!reminder) return null;
  const snapTarget = findReminderSnapTarget({
    ...geometry,
    dropPosition: position,
    players: players.map(({ seat, position, stack }) => ({
      seatId: seat.id,
      position,
      anchoredReminderCount: stack.length - (stack.includes(reminder) ? 1 : 0),
    })),
  });
  return { kind: "reminder" as const, reminder, position, snapTarget };
}

export function getReminderPreviewPositions(
  { geometry, players }: BoardLayout,
  drop: ReturnType<typeof getBoardDrop>,
) {
  const positions = new Map<string, CanvasPosition>();
  if (drop?.kind === "player" && drop.player.stack.length > 0) {
    positionStack(positions, geometry, {
      ...drop.player,
      position: drop.dragPosition,
    });
  } else if (drop?.snapTarget) {
    const { reminder, snapTarget } = drop;
    for (const player of players) {
      const source =
        reminder.anchoredOrder !== null && player.seat === reminder.seat;
      const target =
        player.seat.id === snapTarget.seatId ? snapTarget : undefined;
      if (!source && !target) continue;
      const stack = player.stack.filter((item) => item !== reminder);
      positionStack(positions, geometry, { ...player, stack }, target);
    }
  }
  return positions;
}
