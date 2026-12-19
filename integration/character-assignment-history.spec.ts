import {
  createGameViaApi,
  expect,
  getPlayerSnapshot,
  joinGameViaApi,
  test,
} from "./fixtures/multiplayer";

test("@tablet a partial deal appears as one expandable entry in storyteller history", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller);
  const code = snapshot.game.joinCode;
  const player = await createActor();
  const { seatId } = await joinGameViaApi(player, code, "Mira");
  await page.goto(`/game/${code}/storyteller`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Players").click();
  await button("Assign Mira").click();
  await button("Chef").click();
  await button("Distribute Roles").click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Monk", "Empath", "Poisoner", "Imp"]) {
    await dialog.getByRole("button", { name, exact: true }).click();
  }
  const deal = dialog.getByRole("button", {
    name: "Distribute Roles",
    exact: true,
  });
  await deal.click();

  await button("Players").click();
  const dealtPlayers = snapshot.seats
    .filter((seat) => seat.id !== seatId)
    .map((seat) => seat.playerName);
  const dealtRoles = await Promise.all(
    dealtPlayers.map((name) =>
      page
        .getByRole("button", { name: `Change ${name}'s Character` })
        .innerText(),
    ),
  );
  await button("Distribute Roles").click();
  await expect(dialog.getByText("All players have a role.")).toBeVisible();
  await expect(deal).toBeDisabled();
  await dialog.getByRole("button", { name: "Close Role Distribution" }).click();
  await button("Game").click();
  await page.getByRole("tab", { name: "History" }).click();
  const entries = page
    .getByRole("list", { name: "Setup events" })
    .getByRole("listitem");
  await expect(entries).toHaveText([
    /4 characters assigned/,
    /Mira was assigned the Chef/,
  ]);
  const details = entries.first().locator("details");
  await expect(details).toHaveJSProperty("open", false);
  await details.locator("summary").press("Enter");
  await expect(details.getByRole("columnheader")).toHaveText([
    "Player",
    "Character",
  ]);
  await expect(details.getByRole("rowheader")).toHaveText(dealtPlayers);
  await expect(details.getByRole("cell")).toHaveText(dealtRoles);
  await details.locator("summary").press("Enter");
  await expect(details).toHaveJSProperty("open", false);
  expect(
    (await getPlayerSnapshot(player, code, seatId)).snapshot,
  ).not.toHaveProperty("events");

  await button("Players").click();
  await button("Clear All").click();
  await button("Game").click();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(entries).toHaveText([
    /5 assignments cleared/,
    /4 characters assigned/,
    /Mira was assigned the Chef/,
  ]);
  const cleared = entries.first();
  await cleared.locator("summary").click();
  await expect(cleared.getByRole("columnheader")).toHaveText([
    "Player",
    "Previous character",
  ]);
  await expect(cleared.getByRole("row", { name: "Mira Chef" })).toBeVisible();
});
