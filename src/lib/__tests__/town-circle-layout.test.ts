import { describe, expect, it } from "vitest";

import { MAX_PLAYERS, MIN_STARTING_PLAYERS } from "@/lib/game-data/constants";
import {
  getTownCircleLayout,
  isDefaultTownCrowded,
  shouldUseCompactTownLayout,
  STORYTELLER_BOARD_INSETS,
} from "@/lib/town-circle-layout";

const insets = { top: 86, right: 0, bottom: 10, left: 0 };

describe("responsive town circle", () => {
  it("uses the compact layout for narrow and portrait boards", () => {
    expect(shouldUseCompactTownLayout({ width: 390, height: 560 })).toBe(true);
    expect(shouldUseCompactTownLayout({ width: 768, height: 900 })).toBe(true);
    expect(shouldUseCompactTownLayout({ width: 844, height: 390 })).toBe(true);
    expect(shouldUseCompactTownLayout({ width: 1100, height: 700 })).toBe(
      false,
    );
  });

  it("starts at the top and proceeds clockwise", () => {
    const layout = getTownCircleLayout({
      boardSize: { width: 390, height: 560 },
      seatCount: 7,
      insets,
    });

    expect(layout.positions).toHaveLength(7);
    expect(layout.positions[0]?.x).toBeCloseTo(50);
    expect(layout.positions[1]?.x).toBeGreaterThan(50);
    expect(layout.positions[0]?.y).toBeLessThan(layout.positions[1]?.y ?? 0);
  });

  it("can fit crowded desktop seats without switching off dragging", () => {
    const boardSize = { width: 1024, height: 600 };
    expect(shouldUseCompactTownLayout(boardSize)).toBe(false);
    expect(isDefaultTownCrowded(boardSize, 20)).toBe(true);
    expect(isDefaultTownCrowded({ width: 1440, height: 900 }, 15)).toBe(false);
  });

  it("fits the town when the lowest player label would cover the reminder controls", () => {
    expect(isDefaultTownCrowded({ width: 1024, height: 640 }, 8)).toBe(true);
    expect(isDefaultTownCrowded({ width: 1024, height: 900 }, 8)).toBe(false);
  });

  it.each([
    { width: 740, height: 360 },
    { width: 844, height: 390 },
    { width: 1024, height: 600 },
    { width: 1024, height: 768 },
  ])(
    "keeps all Storyteller seats distinct and clockwise at $width × $height",
    (boardSize) => {
      const insets = STORYTELLER_BOARD_INSETS;
      const centerX = (boardSize.width + insets.left - insets.right) / 2;
      const centerY = (boardSize.height + insets.top - insets.bottom) / 2;

      for (
        let seatCount = MIN_STARTING_PLAYERS;
        seatCount <= MAX_PLAYERS;
        seatCount++
      ) {
        const { positions, tokenSize } = getTownCircleLayout({
          boardSize,
          seatCount,
          insets,
        });
        expect(positions).toHaveLength(seatCount);
        expect(tokenSize).toBeGreaterThanOrEqual(44);
        const seats = positions.map(({ x, y }) => ({
          x: (x * boardSize.width) / 100 - centerX,
          y: (y * boardSize.height) / 100 - centerY,
        }));
        for (const [index, seat] of seats.entries()) {
          const next = seats[(index + 1) % seatCount]!;
          expect(seat.x * next.y - seat.y * next.x).toBeGreaterThan(0);
          for (const other of seats.slice(index + 1)) {
            expect(
              Math.hypot(seat.x - other.x, seat.y - other.y),
              `${seatCount} seats`,
            ).toBeGreaterThanOrEqual(tokenSize);
          }
        }
      }
    },
  );

  it.each([
    { width: 390, height: 560, seatCount: 7 },
    { width: 390, height: 560, seatCount: 15 },
    { width: 320, height: 460, seatCount: 15 },
  ])("keeps $seatCount seats readable on a $width px board", (boardSize) => {
    const layout = getTownCircleLayout({
      boardSize,
      insets,
      seatCount: boardSize.seatCount,
    });
    const minimumDistance = layout.positions.reduce(
      (minimum, position, index) => {
        const next = layout.positions[(index + 1) % layout.positions.length];
        if (!next) return minimum;
        return Math.min(
          minimum,
          Math.hypot(
            ((next.x - position.x) / 100) * boardSize.width,
            ((next.y - position.y) / 100) * boardSize.height,
          ),
        );
      },
      Number.POSITIVE_INFINITY,
    );

    expect(layout.tokenSize).toBeGreaterThanOrEqual(44);
    expect(minimumDistance).toBeGreaterThanOrEqual(layout.tokenSize - 0.5);
    for (const position of layout.positions) {
      expect(position.x).toBeGreaterThan(0);
      expect(position.x).toBeLessThan(100);
      expect(position.y).toBeGreaterThan(0);
      expect(position.y).toBeLessThan(100);
    }
  });
});
