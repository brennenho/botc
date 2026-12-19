import {
  createGameFromHome,
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  joinGameViaApi,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke roster and token edits keep the last nonblank player name", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  const { joinCode, version } = snapshot.game;
  await page.goto(`/game/${joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });

  await button("Players").click();
  const name = page.getByLabel("Name for seat 1", { exact: true });
  await name.fill("  Mira  ");
  await name.press("Enter");
  await expect(name).toHaveValue("Mira");

  for (const draft of ["", "   ", "  Mira  "]) {
    await name.fill(draft);
    await name.press("Tab");
    await expect(name).toHaveValue("Mira");
  }
  await name.fill("Discard");
  await name.press("Escape");
  await expect(name).toHaveValue("Mira");
  await button("Close Players").click();

  const tokenName = page.getByRole("textbox", { name: "Rename Mira" });
  await button("Rename Mira").click();
  await expect(tokenName).toBeFocused();
  await tokenName.fill("Discard");
  await tokenName.press("Escape");
  await button("Rename Mira").click();
  await expect(tokenName).toHaveValue("Mira");
  await page.keyboard.type("  Robin  ");
  await tokenName.press("Enter");
  await expect(button("Rename Robin")).toBeVisible();

  await button("Players").click();
  await expect(name).toHaveValue("Robin");
  await expect
    .poll(async () => {
      const { game, seats } = await getStorytellerSnapshot(actor, joinCode);
      return { version: game.version, name: seats[0]!.playerName };
    })
    .toEqual({ version: version + 2, name: "Robin" });
});

test("@tablet claiming a seat discards an unfinished token rename and preserves rejoin", async ({
  createActor,
}) => {
  const host = await createActor();
  const player = await createActor();
  const { page } = host;
  const { snapshot } = await createGameViaApi(host);
  const { joinCode } = snapshot.game;
  await page.goto(`/game/${joinCode}/storyteller`);
  await page.getByRole("button", { name: "Rename Player 1" }).click();
  const name = page.getByRole("textbox", { name: /^Rename / });
  await name.fill("Local");

  const joined = await joinGameViaApi(player, joinCode, "Avery");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(name).toHaveAccessibleName("Rename Avery");
  await name.press("Enter");
  await expect(
    page.getByRole("button", { name: "Rename Avery" }),
  ).toBeVisible();

  const rejoined = await joinGameViaApi(player, joinCode, "Avery");
  expect(rejoined.seatId).toBe(joined.seatId);
  const saved = await getStorytellerSnapshot(host, joinCode);
  expect(saved.seats.filter((seat) => seat.claimedByPlayer)).toMatchObject([
    { id: joined.seatId, playerName: "Avery" },
  ]);
});

test("a same-name claim resets the roster draft and allows a new rename", async ({
  createActor,
}) => {
  const host = await createActor();
  const player = await createActor();
  const { page } = host;
  const { snapshot } = await createGameViaApi(host);
  const { joinCode } = snapshot.game;
  await page.goto(`/game/${joinCode}/storyteller`);
  await page.getByRole("button", { name: "Players", exact: true }).click();
  const name = page.getByLabel("Name for seat 1", { exact: true });
  await name.fill("Local");

  await joinGameViaApi(player, joinCode, "Player 1");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("button", { name: "Seat 1, Online Player" }),
  ).toBeVisible();
  await expect(name).toHaveValue("Player 1");

  await name.fill("Robin");
  await name.press("Tab");
  await expect
    .poll(
      async () =>
        (await getStorytellerSnapshot(host, joinCode)).seats[0]!.playerName,
    )
    .toBe("Robin");
});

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

test("@smoke a full bag disables the extra Drunk but a nonstandard deal can go ahead", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor, { playerCount: 7 });
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Players").click();
  await button("Distribute Roles").click();
  const dialog = page.getByRole("dialog", { name: "Distribute Roles" });
  const deal = dialog.getByRole("button", { name: "Distribute Roles" });
  for (const role of [
    "Washerwoman",
    "Librarian",
    "Undertaker",
    "Monk",
    "Mayor",
    "Poisoner",
    "Imp",
  ]) {
    await button(role).click();
  }
  await expect(deal).toBeEnabled();
  await expect(button("Drunk")).toBeDisabled();
  await button("Imp").click();
  await expect(deal).toBeDisabled();
  await button("Drunk").click();
  await expect(deal).toBeDisabled();
  await button("Imp").click();
  const warning =
    "This setup normally has no Outsiders. The Drunk counts as one, even with a Townsfolk token.";
  await expect(dialog.getByText(warning)).toBeVisible();
  await expect(deal).toHaveAccessibleDescription(warning);
  await expect(deal).toBeEnabled();
  await button("Drunk").click();
  await expect(dialog.getByText(warning)).toBeHidden();
  await expect(deal).toHaveAccessibleDescription("");
  await expect(button("Drunk")).toBeDisabled();

  await button("Imp").click();
  await button("Drunk").click();
  await button("Imp").click();
  await deal.click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => {
      const game = await getStorytellerSnapshot(actor, snapshot.game.joinCode);
      return game.seats.filter((seat) => seat.roleId).length;
    })
    .toBe(7);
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
