import { describe, expect, it } from "vitest";
import { placeBoardGuide, placeGuide } from "@/lib/storyteller-guide-layout";

describe("arranging the town", () => {
  const board = { left: 0, right: 1200, top: 0, bottom: 800 };
  const card = { width: 344, height: 168 };

  it("starts in the center of the circle", () => {
    expect(placeBoardGuide(board, card, [])).toEqual({ left: 428, top: 316 });
  });

  it("avoids a player and reminder dropped in the center", () => {
    const token = { left: 544, right: 656, top: 344, bottom: 456 };
    const reminder = { left: 564, right: 636, top: 468, bottom: 540 };
    const result = placeBoardGuide(board, card, [token, reminder]);
    expect(result.top + card.height).toBeLessThan(token.top);
    expect(result.top).toBeGreaterThan(board.top);
  });
});

describe("storyteller guide placement", () => {
  it("leaves room for the sync banner and toolbar above a sheet tab", () => {
    const card = placeGuide({
      anchor: { left: 340, right: 376, top: 70, bottom: 130 },
      toolbar: { left: 16, right: 330, top: 70, bottom: 122 },
      rightEdge: 340,
      topEdge: 54,
      bottomEdge: 390,
      measureHeight: () => 168,
    });
    expect(card.top).toBeGreaterThan(122);
    expect(card.top + 168).toBeLessThan(390);
  });

  it("moves below the token on tall screens", () => {
    const token = { left: 400, right: 512, top: 149, bottom: 261 };
    const card = placeGuide({
      anchor: { left: 526, right: 864, top: 12, bottom: 396 },
      token,
      rightEdge: 876,
      topEdge: 0,
      bottomEdge: 1368,
      measureHeight: () => 190,
    });
    expect(card.top).toBeGreaterThan(token.bottom);
  });

  it("leaves room to drag a reminder but prioritizes the player on short boards", () => {
    const token = { left: 584, right: 696, top: 64, bottom: 176 };
    const reminder = { left: 604, right: 676, top: 187, bottom: 259 };
    const options = {
      anchor: { left: 710, right: 1070, top: 12, bottom: 396 },
      token,
      reminders: [reminder],
      rightEdge: 1244,
      topEdge: 0,
      measureHeight: () => 220,
    };
    const tall = placeGuide({ ...options, bottomEdge: 800 });
    expect(tall.top).toBeGreaterThan(reminder.bottom);

    const short = placeGuide({ ...options, bottomEdge: 450 });
    expect(short.top).toBeGreaterThan(token.bottom);
    expect(short.top + options.measureHeight()).toBeLessThan(450);
  });

  it("uses the space below a right-hand seat when the full card would cover it", () => {
    const token = { left: 390, right: 434, top: 124, bottom: 168 };
    const card = placeGuide({
      anchor: { left: 12, right: 292, top: 12, bottom: 308 },
      token,
      rightEdge: 532,
      topEdge: 0,
      bottomEdge: 320,
      measureHeight: (_, compact) => (compact ? 120 : 184),
    });
    expect(card.left).toBeGreaterThan(292);
    expect(card.top).toBeGreaterThan(token.bottom);
    expect(card.top + 120).toBeLessThan(320);
  });
});
