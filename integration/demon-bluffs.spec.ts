import {
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  patchStorytellerViaApi,
  test,
} from "./fixtures/multiplayer";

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
  await button("Set Demon Bluff 1").click();
  const patchResponse = (status: number) =>
    page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" && response.status() === status,
    );
  const saved = Promise.all([patchResponse(409), patchResponse(200)]);
  await button("Washerwoman").click();
  await saved;

  const { gameTokens } = await getStorytellerSnapshot(host, joinCode);
  expect(gameTokens.map(({ position, roleId }) => [position, roleId])).toEqual([
    [0, "washerwoman"],
    [1, "monk"],
  ]);
  await page.reload();
  await expect(button("Change Washerwoman Demon Bluff")).toBeVisible();
  await expect(button("Set Demon Bluff 3")).toBeVisible();
  await button("Info").click();
  await expect(button("Demon Bluffs: 2 of 3 Bluffs Set")).toBeDisabled();
});
