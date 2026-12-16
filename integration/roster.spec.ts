import {
  createGameViaApi,
  expect,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke the Players panel keeps character names aligned during a partial deal", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Players").click();
  await expect(button("Distribute Roles")).toHaveAttribute(
    "aria-haspopup",
    "dialog",
  );
  await expect(button("Reset Token Positions")).toBeVisible();
  await expect(button("Clear All")).toBeDisabled();
  await expect(button("Remove Player 1")).toBeVisible();
  await expect(button("Assign Player 1")).toHaveAttribute(
    "aria-haspopup",
    "dialog",
  );
  await button("Assign Player 1").click();
  await button("Washerwoman").click();
  await button("Assign Player 2").click();
  await button("Imp").click();
  await expect(button("Clear All")).toBeEnabled();
  await expect(button("Change Player 2's Character")).toBeVisible();

  for (const [column, count] of [
    [".roster-role .character-token", 2],
    [".roster-role > span:last-child", 5],
    [".roster-role-clear", 2],
  ] as const) {
    const positions = await page
      .locator(column)
      .evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().left),
      );
    expect(positions).toHaveLength(count);
    expect(new Set(positions).size, column).toBe(1);
  }
});
