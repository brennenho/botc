import {
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  patchStorytellerViaApi,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke @tablet the Demon bluff rack saves a set only on confirmation", async ({
  createActor,
}) => {
  const host = await createActor();
  const { page } = host;
  const { snapshot } = await createGameViaApi(host);
  const { joinCode } = snapshot.game;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(`/game/${joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  let writes = 0;
  page.on("request", (request) => {
    if (request.method() === "PATCH") writes++;
  });
  const confirm = async () => {
    const saved = page.waitForResponse(
      (response) => response.request().method() === "PATCH" && response.ok(),
    );
    await button("Confirm").click();
    await saved;
  };

  await button("Demon Bluffs").click();
  await button("Chef").click();
  await button("Cancel").click();
  await button("Demon Bluffs").click();
  await expect(button("Chef")).toHaveAttribute("aria-pressed", "false");
  for (const name of ["Chef", "Monk", "Mayor"]) await button(name).click();
  await expect(page.getByText("3 of 3 selected")).toBeVisible();
  await expect(button("Empath")).toBeDisabled();
  await button("Remove Monk").click();
  await button("Empath").click();
  expect(writes).toBe(0);
  await confirm();
  expect(writes).toBe(1);
  await page.reload();
  await button("Demon Bluffs, Chef, Empath, Mayor").click();
  for (const name of ["Chef", "Empath", "Mayor"]) {
    await expect(button(name)).toHaveAttribute("aria-pressed", "true");
    await button(name).click();
  }
  await confirm();
  await expect(button("Demon Bluffs")).toBeVisible();
  expect(writes).toBe(2);
  expect((await getStorytellerSnapshot(host, joinCode)).gameTokens).toEqual([]);
});

test("retrying a contested Demon bluff replaces the other choice in that slot", async ({
  createActor,
}) => {
  const host = await createActor({ ignoredClientErrors: [/409 \(Conflict\)/] });
  const { page } = host;
  const { snapshot } = await createGameViaApi(host);
  const { joinCode, version } = snapshot.game;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto(`/game/${joinCode}/storyteller`);

  // Fill the same slot and a second one after the browser prepares its first PATCH.
  await page.route(
    "**/api/storyteller",
    async (route) => {
      const other = await patchStorytellerViaApi(host, joinCode, version, {
        gameTokens: ["Chef", "Monk"].map((label, position) => ({
          id: crypto.randomUUID(),
          seatId: null,
          tokenType: "bluff",
          roleId: label.toLowerCase(),
          label,
          position,
          metadata: {},
        })),
      });
      expect(other.status()).toBe(200);
      await route.continue();
    },
    { times: 1 },
  );
  await button("Demon Bluffs").click();
  await button("Washerwoman").click();
  const patchResponse = (status: number) =>
    page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" && response.status() === status,
    );
  const saved = Promise.all([patchResponse(409), patchResponse(200)]);
  await button("Confirm").click();
  await saved;

  const { gameTokens } = await getStorytellerSnapshot(host, joinCode);
  expect(gameTokens.map(({ position, roleId }) => [position, roleId])).toEqual([
    [0, "washerwoman"],
    [1, "monk"],
  ]);
  await page.reload();
  await expect(button("Demon Bluffs, Washerwoman, Monk")).toBeVisible();
  await button("Info").click();
  await expect(button("Demon Bluffs: 2 of 3 Bluffs Set")).toBeDisabled();
});
