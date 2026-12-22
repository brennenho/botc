import type { Locator } from "@playwright/test";

import {
  createGameViaApi,
  expect,
  patchStorytellerViaApi,
  test,
} from "./fixtures/multiplayer";

async function tapCenter(token: Locator, hasTouch: boolean) {
  const { x, y } = await token.evaluate(async (element) => {
    const position = element.closest(
      ".canvas-player-position, .canvas-reminder-position",
    )!;
    await Promise.all(
      position.getAnimations().map((animation) => animation.finished),
    );
    const rect = element.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  });

  // Dispatch at the physical center even if a neighboring token covers it.
  const page = token.page();
  if (hasTouch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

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
      await tapCenter(token, hasTouch);
      const menu = page.getByRole("dialog", {
        name: `Player ${number} controls`,
      });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  }
});

test("@tablet adjacent reminders select the token at the tapped center", async ({
  context,
  page,
  hasTouch,
}) => {
  const host = { context, page };
  const { snapshot } = await createGameViaApi(host, { playerCount: 20 });
  const { joinCode, version } = snapshot.game;
  const update = await patchStorytellerViaApi(host, joinCode, version, {
    gameTokens: ["Poisoned", "Safe"].map((label, index) => ({
      id: crypto.randomUUID(),
      seatId: snapshot.seats[4 + index]!.id,
      tokenType: "reminder" as const,
      label,
      roleId: index === 0 ? "poisoner" : "monk",
      position: index,
      metadata: {},
    })),
  });
  expect(update.ok()).toBe(true);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`/game/${joinCode}/storyteller`);
  const board = page.locator(".grimoire-board");
  await expect(board).toHaveClass(/is-compact-layout/);
  for (const name of [
    "Poisoned reminder on Player 5",
    "Safe reminder on Player 6",
  ]) {
    const reminder = board.getByRole("button", { name });
    await tapCenter(reminder, hasTouch);
    await expect(reminder).toHaveAttribute("aria-pressed", "true");
  }
});
