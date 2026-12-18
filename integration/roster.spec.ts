import {
  createGameFromHome,
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("a game can drop below five players after creation", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  const joinCode = await createGameFromHome(actor, { playerCount: 5 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Skip guide").click();
  await button("Players").click();
  await button("Remove Player 5").click();
  await button("Click Again to Remove Player 5").click();
  await expect
    .poll(
      async () => (await getStorytellerSnapshot(actor, joinCode)).seats.length,
    )
    .toBe(4);
});

test("Add Player and its shortcut stop at 20 seats", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor, { playerCount: 19 });
  const { joinCode, version } = snapshot.game;
  await page.goto(`/game/${joinCode}/storyteller`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Players").click();
  const add = button("Add Player");
  const names = page.getByRole("textbox", { name: /^Name for seat / });

  await add.click();
  await expect(add).toBeDisabled();
  await page.keyboard.press("a");
  await expect(names).toHaveCount(20);

  await button("Remove Player 20").click();
  await button("Click Again to Remove Player 20").click();
  await expect(add).toBeEnabled();
  await page.keyboard.press("a");
  await expect(add).toBeDisabled();
  await expect(names).toHaveCount(20);
  await expect
    .poll(
      async () => (await getStorytellerSnapshot(actor, joinCode)).game.version,
    )
    .toBe(version + 3);
});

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
  await expect(button("Imp, Change Player 2's Character")).toBeVisible();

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
