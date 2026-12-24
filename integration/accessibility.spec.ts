import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import {
  createGameViaApi,
  expect,
  joinGameViaApi,
  patchStorytellerViaApi,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    // Base UI inserts inert focus guards around dialogs.
    .exclude("[data-base-ui-focus-guard]")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const failures = violations.flatMap(({ id, nodes }) =>
    nodes.map(({ target }) => `${id} on ${target.join(" ")}`),
  );
  expect.soft(failures).toEqual([]);
}

test("@smoke core entry and invitation surfaces have no automated accessibility violations", async ({
  createActor,
}) => {
  const actor = await createActor();
  await actor.page.goto("/");

  await expectNoAxeViolations(actor.page);

  const created = await createGameViaApi(actor);
  const joinCode = created.snapshot.game.joinCode;
  await actor.page.goto(`/game/${joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(actor.page);
  await actor.page
    .getByRole("button", { name: `Invite players ${joinCode}` })
    .click();
  await expect(
    actor.page.getByRole("dialog", { name: "Invite Players" }),
  ).toBeVisible();

  await expectNoAxeViolations(actor.page);
});

test("@tablet assigned roles and Night Order keep readable labels after a step is completed", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller);
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Players").click();
  await button("Assign Player 1").click();
  await button("Chef").click();
  await button("Assign Player 2").click();
  await button("Poisoner").click();
  await expect(button("Poisoner, Change Player 2's Character")).toBeVisible();
  await expectNoAxeViolations(page);

  await button("Distribute Roles").click();
  await expect(button("Chef Assigned to Player 1")).toBeVisible();
  await expectNoAxeViolations(page);
  await button("Close Role Distribution").click();

  await button("Game").click();
  const night = page.getByRole("tabpanel", { name: "Night order" });
  const step = night.getByRole("button", { name: /Poisoner Player 2/ });
  await step.press("Space");
  await expect(step).toHaveAttribute("aria-pressed", "true");
  await expectNoAxeViolations(page);

  // The same step appears on both nights, with independent completion states.
  await page.keyboard.press("2");
  await expect(step).toHaveAttribute("aria-pressed", "false");
  await expect(step).toBeFocused();
  await page.keyboard.press("1");
  await expect(step).toHaveAttribute("aria-pressed", "true");
  await expect(step).toBeFocused();
});

test("information token artwork stays visible in forced colors", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller);
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  await page.getByRole("button", { name: "Info", exact: true }).click();

  for (const [name, artwork] of [
    ["This player is", /\/this-player-is\.webp/],
    ["Demon information:", /\/demon\.webp/],
    ["Minion information:", /\/minions\.webp/],
  ] as const) {
    const action = page.getByRole("button", { name });
    const icon = action.locator(".information-token-icon");
    await expect(icon).toHaveCSS("mask-image", artwork);
    const foreground = await action.evaluate(
      (el) => getComputedStyle(el).color,
    );
    await expect(icon).toHaveCSS("background-color", foreground);
  }
});

test("@tablet players can identify seat tokens and scroll Reference with the keyboard", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const player = await createActor();
  const { snapshot } = await createGameViaApi(storyteller);
  const { joinCode } = snapshot.game;
  const { seatId } = await joinGameViaApi(player, joinCode, "Alice");
  const { page } = player;
  await page.goto(`/game/${joinCode}/player/${seatId}`);
  await expect(page.getByRole("switch", { name: "Hide" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Alice, Not Assigned/ }),
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Reference", exact: true }).click();
  const script = page.getByRole("tabpanel", { name: "Script" });
  const title = script.getByRole("heading", { level: 1 });
  await expect(title).toBeInViewport();
  await expectNoAxeViolations(page);
  await page.getByRole("tab", { name: "Script" }).press("Tab");
  await expect(script).toBeFocused();
  await page.keyboard.press("PageDown");
  await expect(title).not.toBeInViewport();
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
  await expect(openSeat).toHaveAccessibleName("Seat 2 Open, Thief, Traveller");

  // Hold any border transition so a lingering alignment color can't escape the check.
  await page.addStyleTag({
    content: ".player-token.is-redacted { transition-delay: 30s }",
  });
  const alignmentColor = await ownToken.evaluate(
    (token) => getComputedStyle(token).borderTopColor,
  );
  await hide.click();
  await expect(ownToken).not.toHaveCSS("border-top-color", alignmentColor);
  await expect(page.getByLabel("Your Character")).toContainText(
    "Screen Hidden",
  );
  expect(await page.getByRole("main").ariaSnapshot()).not.toMatch(
    /Chef|Thief|Traveller/,
  );
  await expect(ownToken).toHaveAccessibleName(/^Alice, Character Hidden\b/);
  await expect(openSeat).toHaveAccessibleName("Seat 2 Open");

  await hide.click();
  await expect(ownToken).toHaveAccessibleName(/Alice, Chef/);
  await expect(openSeat).toHaveAccessibleName("Seat 2 Open, Thief, Traveller");
});
