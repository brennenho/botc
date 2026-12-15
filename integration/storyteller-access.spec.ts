import {
  createGameViaApi,
  expect,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke a blocked storyteller can reload without replaying a rejected save", async ({
  createActor,
}) => {
  const actor = await createActor({
    ignoredClientErrors: [/Failed to load resource.*403/],
  });
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  await page.getByRole("button", { name: "Game", exact: true }).click();

  let blocked = true;
  let writes = 0;
  await page.route("**/api/storyteller**", async (route) => {
    if (route.request().method() === "PATCH") writes++;
    if (!blocked) return route.continue();
    await route.fulfill({
      status: 403,
      contentType: "text/html",
      body: "<html>Forbidden</html>",
    });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Updates paused")).toBeVisible();
  blocked = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Updates paused")).toBeHidden();

  blocked = true;
  const begin = page.getByRole("button", { name: "Begin Night 1" });
  await begin.click();
  const notice = page.getByRole("alert").filter({ hasText: "Editing paused" });
  await expect(notice).toContainText("Your last save was blocked.");
  const noticeBox = await notice.boundingBox();
  for (const surface of [".grimoire-board", ".side-sheet", ".global-dock"]) {
    const box = await page.locator(surface).boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(noticeBox!.y + noticeBox!.height);
  }
  await expect(page.locator(".toolbar-phase")).toHaveText("Night 1");
  const reload = page.getByRole("button", { name: "Discard changes & reload" });
  await reload.click();
  await expect(reload).toBeEnabled();
  await expect(notice).toContainText(
    "Reload failed. Your changes are still here.",
  );

  blocked = false;
  await reload.click();
  await expect(notice).toBeHidden();
  await expect(page.locator(".toolbar-phase")).toHaveText("Setup");
  expect(writes).toBe(1);
  const saved = page.waitForResponse(
    (response) => response.request().method() === "PATCH" && response.ok(),
  );
  await begin.click();
  await saved;
  expect(writes).toBe(2);
});
