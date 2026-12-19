import type { Page } from "@playwright/test";

import {
  createGameFromHome,
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  joinGameFromHome,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

async function expectBoardWithoutGuide(page: Page) {
  await page.getByRole("button", { name: "Players", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Assign Player 1" }),
  ).toBeVisible();
  await expect(page.locator("dialog.storyteller-guide")).toHaveCount(0);
}

test("@smoke @tablet the first guide runs on the live board without changing the game", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const code = await createGameFromHome(storyteller);
  const guide = page.locator("dialog.storyteller-guide");
  const viewport = page.viewportSize()!;
  if (viewport.height > viewport.width) {
    await expect(
      page.getByText("Rotate to landscape for the grimoire."),
    ).toBeVisible();
    await expect(guide).toBeHidden();
  }
  await rotateStorytellerIfPrompted(page);
  const initial = await getStorytellerSnapshot(storyteller, code);
  await expect(guide).toHaveAccessibleName("Assign characters");
  await expect(guide.locator("#guide-description")).toHaveText(
    "Use Assign to manually assign specific characters or Distribute Roles to deal at random.",
  );
  const compact = await page
    .locator(".grimoire-board.is-compact-layout")
    .isVisible();
  const steps = compact ? 4 : 5;
  await expect(guide.locator("#guide-progress")).toHaveText(
    `Step 1 of ${steps}`,
  );
  const next = guide.getByRole("button", { name: "Next" });
  for (let step = 1; step < steps; step++) await next.click();
  await guide.getByRole("button", { name: "Finish guide" }).click();
  await expect(
    page.getByRole("button", { name: "Storyteller guide" }),
  ).toBeFocused();
  await expect(page.locator(".side-sheet")).toHaveCount(0);
  expect(await getStorytellerSnapshot(storyteller, code)).toEqual(initial);

  await createGameFromHome(storyteller);
  await expectBoardWithoutGuide(page);
});

test("skipping the guide persists across games and still allows replay", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  await createGameFromHome(actor);
  await page.getByRole("button", { name: "Skip guide" }).click();
  await createGameFromHome(actor);
  await expectBoardWithoutGuide(page);
  await page.getByRole("button", { name: "Storyteller guide" }).click();
  await expect(
    page.getByRole("dialog", { name: "Assign characters" }),
  ).toBeVisible();
});

test("reloading mid-guide consumes only the current game's offer", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  await createGameFromHome(actor);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.reload();
  await expectBoardWithoutGuide(page);
  await createGameFromHome(actor);
  await expect(
    page.getByRole("dialog", { name: "Assign characters" }),
  ).toBeVisible();
});

test("direct visits and player joins do not trigger onboarding", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { snapshot } = await createGameViaApi(actor);
  const code = snapshot.game.joinCode;
  await actor.page.goto(`/game/${code}/storyteller`);
  await expectBoardWithoutGuide(actor.page);

  const player = await createActor();
  await joinGameFromHome(player, code, "Alice");
  await expect(player.page.getByLabel("Your Character")).toBeVisible();
  await expect(
    player.page.getByRole("button", { name: "Storyteller guide" }),
  ).toHaveCount(0);
  await expect(player.page.locator("dialog.storyteller-guide")).toHaveCount(0);
});
