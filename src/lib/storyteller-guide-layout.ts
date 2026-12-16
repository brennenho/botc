export const GUIDE_MIN_WIDTH = 208;
export const GUIDE_GAP = 16;
const MAX_WIDTH = 344;

type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
type GuideLayout = {
  anchor: Bounds;
  token?: Bounds;
  toolbar?: Bounds;
  rightEdge: number;
  topEdge: number;
  bottomEdge: number;
  measureHeight: (width: number, compact: boolean) => number;
};

export function placeGuide({
  anchor,
  token,
  toolbar,
  rightEdge,
  topEdge,
  bottomEdge,
  measureHeight,
}: GuideLayout) {
  const gap = GUIDE_GAP;
  const roomRight = token ? rightEdge - anchor.right : 0;
  const side = anchor.left >= roomRight ? "left" : "right";
  const available = Math.max(anchor.left, roomRight) - 2 * gap;
  const width = Math.min(MAX_WIDTH, Math.max(GUIDE_MIN_WIDTH, available));
  const left =
    side === "left"
      ? Math.max(gap, anchor.left - width - gap)
      : anchor.right + gap;
  const minTop =
    (toolbar && left < toolbar.right ? toolbar.bottom : topEdge) + gap;
  const height = measureHeight(width, false);
  const center =
    anchor.top + (anchor.bottom - anchor.top) * (token ? 0.75 : 0.5);
  const top = Math.max(
    topEdge + gap,
    Math.min(Math.max(minTop, center - height / 2), bottomEdge - height - gap),
  );
  const position = (x: number, y: number) => ({
    left: x,
    top: y,
    side,
    pointerY: center - y,
  });

  if (
    !token ||
    left >= token.right + gap ||
    left + width <= token.left - gap ||
    top >= token.bottom + gap ||
    top + height <= token.top - gap
  ) {
    return position(left, top);
  }

  const below = token.bottom + gap;
  if (below + height <= bottomEdge - gap) return position(left, below);
  const above = token.top - gap - height;
  if (above >= minTop) return position(left, above);

  const space = side === "left" ? token.left : rightEdge - token.right;
  const narrowWidth = Math.min(width, space - 2 * gap);
  if (narrowWidth >= GUIDE_MIN_WIDTH) {
    const x =
      side === "left" ? token.left - gap - narrowWidth : token.right + gap;
    return position(
      x,
      Math.min(top, bottomEdge - measureHeight(narrowWidth, false) - gap),
    );
  }

  const compactHeight = measureHeight(width, true);
  const moreRoomBelow = bottomEdge - token.bottom >= token.top - topEdge;
  return position(
    left,
    moreRoomBelow ? bottomEdge - compactHeight - gap / 2 : topEdge + gap / 2,
  );
}
