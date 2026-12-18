import AxeBuilder from "@axe-core/playwright";

import {
  createGameViaApi,
  expect,
  joinGameViaApi,
  patchStorytellerViaApi,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke core entry and invitation surfaces have no automated accessibility violations", async ({
  createActor,
}) => {
  const actor = await createActor();
  await actor.page.goto("/");

  const homeResults = await new AxeBuilder({ page: actor.page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(homeResults.violations).toEqual([]);

  const created = await createGameViaApi(actor);
  const joinCode = created.snapshot.game.joinCode;
  await actor.page.goto(`/game/${joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(actor.page);
  await actor.page
    .getByRole("button", { name: `Invite players to game ${joinCode}` })
    .click();
  await expect(
    actor.page.getByRole("dialog", { name: "Invite Players" }),
  ).toBeVisible();

  const invitationResults = await new AxeBuilder({ page: actor.page })
    // Base UI's inert focus guards are browser-specific dialog plumbing, not
    // interactive controls exposed by the application.
    .exclude("[data-base-ui-focus-guard]")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(invitationResults.violations).toEqual([]);
});

test("@smoke Hide conceals private and Traveller roles from the accessibility tree", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const player = await createActor();
  const { snapshot } = await createGameViaApi(storyteller);
  const { joinCode, version } = snapshot.game;
  const response = await patchStorytellerViaApi(
    storyteller,
    joinCode,
    version,
    {
      seats: snapshot.seats.map((seat, index) => {
        if (index === 0) return { ...seat, roleId: "chef" };
        if (index === 1) return { ...seat, roleId: "thief" };
        return seat;
      }),
    },
  );
  expect(response.status()).toBe(200);

  const { seatId } = await joinGameViaApi(player, joinCode, "Alice");
  const { page } = player;
  await page.goto(`/game/${joinCode}/player/${seatId}`);
  const hide = page.getByRole("switch", { name: "Hide" });
  const ownToken = page.getByRole("button", { name: /^Alice\b/ });
  const openSeat = page.getByRole("button", { name: /^Seat 2\b/ });
  await expect(ownToken).toHaveAccessibleName(/Alice, Chef/);
  await expect(openSeat).toHaveAccessibleName("Seat 2, Thief, Traveller, Open");

  await hide.click();
  await expect(page.getByLabel("Your Character")).toContainText(
    "Screen Hidden",
  );
  expect(await page.getByRole("main").ariaSnapshot()).not.toMatch(
    /Chef|Thief|Traveller/,
  );
  await expect(ownToken).toHaveAccessibleName(/^Alice, Character Hidden\b/);
  await expect(openSeat).toHaveAccessibleName("Seat 2, Open");

  await hide.click();
  await expect(ownToken).toHaveAccessibleName(/Alice, Chef/);
  await expect(openSeat).toHaveAccessibleName("Seat 2, Thief, Traveller, Open");
});
