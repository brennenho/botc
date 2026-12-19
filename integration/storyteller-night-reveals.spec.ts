import {
  createGameViaApi,
  expect,
  patchStorytellerViaApi,
  test,
} from "./fixtures/multiplayer";

test("@tablet role reveals keep even spacing and stay clear of the return button", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller);
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: true });
  await button("Info").click();
  await button("This player is").click();
  await button(/^Fortune Teller\b/).click();

  const reveal = page.getByRole("dialog", { name: "This player is" });
  const heading = reveal.getByRole("heading", { name: "This player is" });
  await expect(heading.locator(".information-token-icon")).toHaveCSS(
    "mask-image",
    /this-player-is\.webp/,
  );
  const ability = reveal.getByText(/Each night, choose 2 players/);
  await expect(ability).toBeVisible();
  const spacing = await reveal.evaluate((dialog) => {
    const rect = (selector: string) =>
      dialog.querySelector(selector)!.getBoundingClientRect();
    const title = rect(".player-reveal-title");
    const token = rect(".player-reveal-primary-token");
    const name = rect(".player-reveal-role-copy h2");
    const team = rect(".player-reveal-team");
    const ability = rect(".player-reveal-ability");
    return {
      centerOffset: (title.top + ability.bottom - window.innerHeight) / 2,
      aboveToken: token.top - title.bottom,
      belowToken: name.top - token.bottom,
      aboveTeam: team.top - name.bottom,
      belowTeam: ability.top - team.bottom,
    };
  });
  expect(Math.abs(spacing.centerOffset)).toBeLessThan(1);
  expect(Math.abs(spacing.aboveToken - spacing.belowToken)).toBeLessThan(1);
  expect(Math.abs(spacing.aboveTeam - spacing.belowTeam)).toBeLessThan(1);

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(ability).toBeInViewport({ ratio: 1 });
  await button("Return to Grimoire").click();
  const confirm = button("Tap again to show the Grimoire");
  const bottom = await ability.evaluate(
    (el) => el.getBoundingClientRect().bottom,
  );
  expect(bottom).toBeLessThan(
    await confirm.evaluate((el) => el.getBoundingClientRect().top),
  );
  await confirm.click();
  await expect(reveal).toBeHidden();
});

test("@tablet night reveals complete only the originating step on return to the grimoire", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller, { playerCount: 7 });
  const { joinCode, version } = snapshot.game;
  const update = await patchStorytellerViaApi(storyteller, joinCode, version, {
    seats: snapshot.seats.map((seat, index) => {
      const roleId = ["imp", "scarletwoman"][index];
      return roleId ? { ...seat, roleId, alignment: "evil" } : seat;
    }),
    gameTokens: ["Chef", "Monk", "Soldier"].map((label, position) => ({
      id: crypto.randomUUID(),
      seatId: null,
      tokenType: "bluff",
      roleId: label.toLowerCase(),
      label,
      position,
      metadata: {},
    })),
  });
  expect(update.status()).toBe(200);
  await page.goto(`/game/${joinCode}/storyteller`);

  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: true });
  const step = (name: string) =>
    page.locator(".night-order-row-main").filter({ hasText: name });
  const minion = step("Minion information");
  const demon = step("Demon information");
  const returnToGrimoire = async () => {
    await button("Return to Grimoire").click();
    await button("Tap again to show the Grimoire").click();
  };

  await button("Game").click();
  await button("Begin Night 1").click();
  await button("Info").click();
  await button(/^Evil Traveller information:/).click();
  const traveller = page.getByRole("dialog", { name: "This is the Demon" });
  await expect(traveller).toContainText("Player 1");
  await expect(traveller).not.toContainText(/Player 2|Chef|Monk|Soldier/);
  await returnToGrimoire();
  await button(/^Minion information:/).click();
  await expect(
    page.getByRole("dialog", { name: "This is the Demon" }),
  ).toContainText("Player 2");
  await returnToGrimoire();
  await button("Game").click();
  await expect(minion).toHaveAttribute("aria-pressed", "false");

  await button(/^Show the Demon\b/).click();
  await expect(
    page.getByRole("heading", { name: "This is the Demon" }),
  ).toBeVisible();
  await button("Return to Grimoire").click();
  await expect(minion).toHaveAttribute("aria-pressed", "false");
  await button("Tap again to show the Grimoire").click();
  await expect(minion).toHaveAttribute("aria-pressed", "true");
  await expect(demon).toHaveAttribute("aria-pressed", "false");

  await button(/^Show Demon information/).click();
  await returnToGrimoire();
  await expect(demon).toHaveAttribute("aria-pressed", "true");
  await expect(minion).toHaveAttribute("aria-pressed", "true");

  await button("Begin Day 1").click();
  await button("Begin Night 2").click();
  const scarletWoman = step("Scarlet Woman");
  const showCharacter = page
    .locator(".night-order-row")
    .filter({ has: scarletWoman })
    .getByRole("button", { name: /Show their character/ });
  await showCharacter.click();
  await button("Close Character Picker").click();
  await expect(scarletWoman).toHaveAttribute("aria-pressed", "false");

  // An Info reveal must not inherit the cancelled night picker's step.
  await button("Info").click();
  await button("This player is").click();
  await page.keyboard.press("c");
  await button("Imp In play").click();
  const reveal = page.getByRole("dialog", { name: "This player is" });
  await expect(reveal.getByRole("heading", { name: "Imp" })).toBeVisible();
  await returnToGrimoire();
  await expect(button("Info")).toHaveAttribute("aria-pressed", "true");
  await button("Game").click();
  await expect(scarletWoman).toHaveAttribute("aria-pressed", "false");

  await showCharacter.click();
  await button("Imp In play").click();
  await expect(scarletWoman).toHaveAttribute("aria-pressed", "false");
  await returnToGrimoire();
  await expect(scarletWoman).toHaveAttribute("aria-pressed", "true");
  await expect(step("The Imp chooses")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
