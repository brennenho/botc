import { describe, expect, it } from "vitest";

import { getPlayerMenuPlacement } from "@/lib/player-menu-layout";

const boardSize = { width: 1180, height: 820 };

describe("player menu placement", () => {
  it("opens toward the board from a player on the left", () => {
    const placement = getPlayerMenuPlacement({
      playerPosition: { x: 12, y: 50 },
      boardSize,
      tokenSize: 112,
    });

    expect(placement.side).toBe("right");
    expect(placement.left).toBeGreaterThan((boardSize.width * 12) / 100);
  });

  it("opens toward the board from a player on the right", () => {
    const placement = getPlayerMenuPlacement({
      playerPosition: { x: 88, y: 50 },
      boardSize,
      tokenSize: 112,
    });

    expect(placement.side).toBe("left");
    expect(placement.left + placement.width).toBeLessThan(
      (boardSize.width * 88) / 100,
    );
  });

  it("keeps the menu inside the board at vertical edges", () => {
    const top = getPlayerMenuPlacement({
      playerPosition: { x: 50, y: 4 },
      boardSize,
      tokenSize: 112,
    });
    const bottom = getPlayerMenuPlacement({
      playerPosition: { x: 50, y: 96 },
      boardSize,
      tokenSize: 112,
    });

    expect(top.top).toBe(12);
    expect(bottom.top + 560).toBe(boardSize.height - 12);
  });

  it.each([568, 667, 740])(
    "makes room for the guide and token at %ipx",
    (width) => {
      const options = {
        playerPosition: { x: ((width - 36) / width) * 50, y: 40 },
        boardSize: { width, height: 320 },
        tokenSize: 44,
      };
      const menu = getPlayerMenuPlacement({ ...options, guideRightInset: 36 });
      expect(menu.left).toBeGreaterThan(
        (width - 36) / 2 + options.tokenSize / 2,
      );
      expect(menu.left + menu.width).toBeLessThan(width - 36);
      expect(menu.left).toBeGreaterThanOrEqual(240);
      expect(getPlayerMenuPlacement(options).width).toBe(360);
    },
  );
});
