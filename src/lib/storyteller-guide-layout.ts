export const GUIDE_MIN_WIDTH = 208;
export const GUIDE_GAP = 16;
const MAX_WIDTH = 344;

type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

// Start inside the circle. If a token lands there, try the nearest clear space.
export function placeBoardGuide(
  board: Bounds,
  { width, height }: Pick<DOMRect, "width" | "height">,
  tokens: Bounds[],
) {
  const gap = GUIDE_GAP;
  const x = (board.left + board.right - width) / 2;
  const y = (board.top + board.bottom - height) / 2;
  const center = { left: x, top: y };
  const candidates = [center];
  for (const token of tokens) {
    candidates.push(
      { left: x, top: token.top - height - gap },
      { left: x, top: token.bottom + gap },
      { left: token.left - width - gap, top: y },
      { left: token.right + gap, top: y },
    );
  }
  let best = center;
  let fewestOverlaps = Infinity;
  let shortestDistance = Infinity;
  for (const candidate of candidates) {
    const { left, top } = candidate;
    if (
      left < board.left + gap ||
      top < board.top + gap ||
      left + width > board.right - gap ||
      top + height > board.bottom - gap
    )
      continue;
    const overlap = tokens.filter(
      (token) =>
        left < token.right + gap &&
        left + width > token.left - gap &&
        top < token.bottom + gap &&
        top + height > token.top - gap,
    ).length;
    const distance = Math.hypot(left - x, top - y);
    if (
      overlap < fewestOverlaps ||
      (overlap === fewestOverlaps && distance < shortestDistance)
    ) {
      best = candidate;
      fewestOverlaps = overlap;
      shortestDistance = distance;
      if (best === center && !overlap) break;
    }
  }
  return best;
}

type GuideLayout = {
  anchor: Bounds;
  token?: Bounds;
  reminders?: Bounds[];
  toolbar?: Bounds;
  rightEdge: number;
  topEdge: number;
  bottomEdge: number;
  measureHeight: (width: number, compact: boolean) => number;
};

export function placeGuide({
  anchor,
  token,
  reminders = [],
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

  if (!token) return position(left, top);

  function besideMenu(items: Bounds[]) {
    const targets = items.filter(
      (item) => left < item.right + gap && left + width > item.left - gap,
    );
    if (
      targets.every(
        (item) => top >= item.bottom + gap || top + height <= item.top - gap,
      )
    )
      return position(left, top);

    const below = Math.max(...targets.map((item) => item.bottom)) + gap;
    if (below + height <= bottomEdge - gap) return position(left, below);
    const above = Math.min(...targets.map((item) => item.top)) - gap - height;
    if (above >= minTop) return position(left, above);
  }

  // Keep reminders reachable if possible. The player token takes priority.
  const placement = reminders.length
    ? (besideMenu([token, ...reminders]) ?? besideMenu([token]))
    : besideMenu([token]);
  if (placement) return placement;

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
