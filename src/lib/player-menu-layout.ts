import type { CanvasPosition } from "@/lib/grimoire-canvas";
import { GUIDE_GAP, GUIDE_MIN_WIDTH } from "@/lib/storyteller-guide-layout";

const DEFAULT_MENU_WIDTH = 360;
const DEFAULT_MENU_HEIGHT = 560;
const DEFAULT_MENU_GAP = 14;
const DEFAULT_MENU_MARGIN = 12;
const COMPACT_MENU_WIDTH = 200;

export function getPlayerMenuPlacement({
  playerPosition,
  boardSize,
  tokenSize,
  guideRightInset,
  menuWidth = DEFAULT_MENU_WIDTH,
  menuHeight = DEFAULT_MENU_HEIGHT,
  gap = DEFAULT_MENU_GAP,
  margin = DEFAULT_MENU_MARGIN,
}: {
  playerPosition: CanvasPosition;
  boardSize: { width: number; height: number };
  tokenSize: number;
  guideRightInset?: number;
  menuWidth?: number;
  menuHeight?: number;
  gap?: number;
  margin?: number;
}) {
  const anchorX = (playerPosition.x / 100) * boardSize.width;
  const anchorY = (playerPosition.y / 100) * boardSize.height;
  const rightEdge = boardSize.width - (guideRightInset ?? 0);
  const clearance = tokenSize / 2 + gap;
  const roomLeft = anchorX - clearance - margin;
  const roomRight = rightEdge - anchorX - clearance - margin;
  let width = Math.min(menuWidth, boardSize.width - margin * 2);
  const guideRoom = GUIDE_MIN_WIDTH + 2 * GUIDE_GAP;
  const preferRight = anchorX <= boardSize.width / 2;
  const canFitGuide =
    guideRightInset !== undefined &&
    rightEdge >= guideRoom + COMPACT_MENU_WIDTH + margin;
  if (canFitGuide) {
    // Keep the token visible and reserve space for the guide beside the menu.
    const preferredRoom = preferRight ? roomRight : roomLeft;
    width = Math.min(
      width,
      Math.max(COMPACT_MENU_WIDTH, preferredRoom),
      rightEdge - margin - guideRoom,
    );
  }
  const side =
    (preferRight && roomRight >= width) || roomLeft < width ? "right" : "left";
  const besideToken =
    side === "right" ? anchorX + clearance : anchorX - clearance - width;
  let left = Math.max(
    margin,
    Math.min(besideToken, rightEdge - width - margin),
  );
  if (canFitGuide && Math.max(left, rightEdge - left - width) < guideRoom) {
    left = side === "right" ? guideRoom : rightEdge - width - guideRoom;
  }
  const top = Math.max(
    margin,
    Math.min(anchorY - menuHeight / 2, boardSize.height - menuHeight - margin),
  );
  const anchorOffset = Math.max(24, Math.min(anchorY - top, menuHeight - 24));

  return { side, left, top, width, anchorOffset } as const;
}
