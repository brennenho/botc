import { createGameViaApi, expect, test } from "./fixtures/multiplayer";

test("@tablet crowded boards open the player at the tapped center", async ({
  context,
  page,
  hasTouch,
}) => {
  const { snapshot } = await createGameViaApi(
    { context, page },
    { playerCount: 20 },
  );
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  const board = page.locator(".grimoire-board");
  await expect(board).toHaveClass(/is-compact-layout/);

  for (const size of [
    { width: 844, height: 390 },
    { width: 1024, height: 600 },
  ]) {
    await page.setViewportSize(size);
    if (size.width === 1024)
      await expect(board).not.toHaveClass(/is-compact-layout/);
    for (const number of [15, 16, 6]) {
      const token = board.getByRole("button", {
        name: new RegExp(`^Player ${number},`),
      });
      const { x, y } = await token.evaluate(async (element) => {
        const seat = element.closest(".canvas-player-position")!;
        await Promise.all(
          seat.getAnimations().map((animation) => animation.finished),
        );
        const rect = element.getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      });

      // Dispatch at the physical center even if a neighboring label covers it.
      if (hasTouch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      const menu = page.getByRole("dialog", {
        name: `Player ${number} controls`,
      });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  }
});
