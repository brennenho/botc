import type { Locator } from "@playwright/test";
import {
  type Actor,
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

const ring = { pseudo: "after" } as const;

async function expectOrbit(target: Locator) {
  await expect(target).toHaveCSS("background-image", /guide-orbit\.svg/, ring);
}

async function expectNoOrbit(target: Locator) {
  await expect(target).toHaveCSS("background-image", "none", ring);
}

async function openGuide(actor: Actor) {
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  const code = snapshot.game.joinCode;
  await page.goto(`/game/${code}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const guide = page.locator("dialog.storyteller-guide");
  await button("Storyteller guide").click();
  await expect(guide).toHaveAccessibleName("Assign characters");
  return { page, code, button, guide };
}

async function expectNoOverlap(first: Locator, second: Locator) {
  await expect
    .poll(
      async () => {
        const [a, b] = await Promise.all([
          first.boundingBox(),
          second.boundingBox(),
        ]);
        return (
          !!a &&
          !!b &&
          (a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y)
        );
      },
      {
        message: `${first.toString()} and ${second.toString()} should both be visible without overlapping`,
      },
    )
    .toBe(true);
}

test("@smoke the guide leaves the active controls clear when the board resizes", async ({
  createActor,
}) => {
  const { page, guide, button } = await openGuide(await createActor());
  const sheet = page.locator(".side-sheet");
  const menu = page.locator(".player-context-menu");
  const token = page.locator(".player-token.is-selected");
  const next = guide.getByRole("button", { name: "Next" });
  await expectNoOverlap(guide, sheet);
  await next.click();
  await expect(guide).toHaveAccessibleName("Track a player");
  const original = page.viewportSize()!;
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [740, 360],
    [912, 1368],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoOverlap(guide, menu);
    await expectNoOverlap(guide, token);
    await expectNoOverlap(menu, token);
    await token.click({ trial: true });
    await expect(page.locator('[data-guide-target="token"]')).toBeInViewport({
      ratio: 0.95,
    });
    await expect(button("All Script Reminders")).toBeInViewport({
      ratio: 0.95,
    });
    await expect(button("Next")).toBeInViewport();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(guide).toBeHidden();
  await expect(menu).toBeHidden();
  await page.setViewportSize(original);
  await expect(guide).toHaveAccessibleName("Track a player");
  await guide.getByRole("button", { name: "Back" }).click();
  await expect(guide).toHaveAccessibleName("Assign characters");
  await next.click();
  if (!(await page.locator(".grimoire-board.is-compact-layout").isVisible())) {
    await next.click();
    await expect(guide).toHaveAccessibleName("Arrange the town");
  }
  await next.click();
  await expect(guide).toHaveAccessibleName("Share information in person");
  await expectNoOverlap(guide, sheet);
  await next.click();
  await expect(guide).toHaveAccessibleName("Run the first night");
  await expectNoOverlap(guide, sheet);
});

test("@smoke Arrange the town is a separate step only when tokens can move", async ({
  createActor,
}) => {
  const desktop = { width: 1280, height: 800 };
  const { page, guide, button } = await openGuide(
    await createActor({ viewport: desktop }),
  );
  const next = guide.getByRole("button", { name: "Next" });
  const back = guide.getByRole("button", { name: "Back" });
  const progress = guide.locator("#guide-progress");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await next.click();
  await expect(guide).toHaveAccessibleName("Track a player");
  await expect(progress).toHaveText("Step 2 of 5");
  await expect(guide).not.toHaveAccessibleDescription(/drag/i);
  await button("All Script Reminders").click();
  await button("Add Poisoned reminder to Player 1").click();
  const reminder = button("Poisoned reminder on Player 1");
  await expectNoOverlap(guide, reminder);
  await next.click();
  await expect(guide).toHaveAccessibleName("Arrange the town");
  await expect(progress).toHaveText("Step 3 of 5");
  await expect(guide).toHaveAccessibleDescription(
    /Drag player tokens .*seating order\. Drop a reminder on another player/,
  );
  await expect(page.locator(".player-context-menu")).toBeHidden();
  const players = page.locator(".grimoire-board .player-token");
  await expect(players).toHaveCount(5);
  const tokens = [...(await players.all()), reminder];
  for (const token of tokens) {
    await expect(token).toHaveCSS(
      "background-image",
      /guide-orbit\.svg#round/,
      ring,
    );
    await expect(token).toHaveCSS("pointer-events", "none", ring);
  }
  await reminder.click({ trial: true });
  await back.click();
  await expect(guide).toHaveAccessibleName("Track a player");
  await expectNoOrbit(players.nth(1));
  await expectNoOrbit(reminder);
  await next.click();

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(progress).toHaveText("Step 2 of 4");
  await expect(
    page.getByRole("dialog", { name: "Player 1 controls" }),
  ).toBeVisible();
  await expect(guide).not.toHaveAccessibleDescription(/drag/i);
  await next.click();
  await expect(guide).toHaveAccessibleName("Share information in person");
  await back.click();
  await expect(guide).toHaveAccessibleName("Track a player");
  await page.setViewportSize(desktop);
  await expect(progress).toHaveText("Step 2 of 5");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await next.click();
  await expect(guide).toHaveAccessibleName("Arrange the town");
  for (const token of tokens) {
    await expectNoOrbit(token);
    await expect(token).toHaveCSS("outline-style", "solid");
  }
});

test("pinning a sheet keeps the arrangement step in the guide", async ({
  createActor,
}) => {
  const { page, guide, button } = await openGuide(
    await createActor({ viewport: { width: 1024, height: 768 } }),
  );
  const next = guide.getByRole("button", { name: "Next" });
  await button("Pin Sheet").click();
  await expect(page.locator(".grimoire-board")).toHaveClass(
    /is-compact-layout/,
  );
  await expect(guide).toContainText("1 of 5");
  await next.click();
  await next.click();
  await expect(guide).toHaveAccessibleName("Arrange the town");
  await expect(page.locator(".grimoire-board")).not.toHaveClass(
    /is-compact-layout/,
  );
  await next.click();
  await expect(guide).toContainText("4 of 5");
  await guide.getByRole("button", { name: "Back" }).click();
  await expect(guide).toHaveAccessibleName("Arrange the town");
});

test("dragging and canceling a drag keep the guide on the current step", async ({
  createActor,
}) => {
  const { page, guide, button } = await openGuide(
    await createActor({ viewport: { width: 1280, height: 800 } }),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const next = guide.getByRole("button", { name: "Next" });
  const token = button(
    "Player 1, Character not assigned. Open player controls",
  );
  const menu = page.getByRole("dialog", { name: "Player 1 controls" });
  async function dragTo(item: Locator, x: number, y: number) {
    await item.hover();
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await expect(guide).toBeHidden();
    await expect(menu).toBeHidden();
  }

  await next.click();
  const original = await token.boundingBox();
  await dragTo(token, 400, 300);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(guide).toHaveAccessibleName("Track a player");
  await expect(menu).toBeVisible();
  await expect.poll(() => token.boundingBox()).toEqual(original);

  // The guide used to jump to this corner and cover the dropped player.
  await dragTo(token, 160, 655);
  await page.mouse.up();
  await expect(guide).toHaveAccessibleName("Track a player");
  await expect(menu).toBeVisible();
  await expectNoOverlap(guide, token);
  await expectNoOverlap(guide, menu);
  await expect
    .poll(async () => (await token.boundingBox())!.y)
    .toBeGreaterThan(550);
  // dnd-kit suppresses clicks for 50 ms after a drop. Release after that window.
  await button("All Script Reminders").click({ delay: 60 });
  await button("Add Poisoned reminder to Player 1").click();
  await next.click();

  const reminder = button("Poisoned reminder on Player 1");
  const second = button(
    "Player 2, Character not assigned. Open player controls",
  );
  const destination = (await second.boundingBox())!;
  await dragTo(
    reminder,
    destination.x + destination.width / 2,
    destination.y + destination.height / 2,
  );
  await expectNoOrbit(second);
  await page.mouse.up();
  await expect(button("Poisoned reminder on Player 2")).toBeVisible();
  await expect(guide).toHaveAccessibleName("Arrange the town");
  await expectOrbit(second);

  const card = (await guide.boundingBox())!;
  await dragTo(token, card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.up();
  await expect(guide).toHaveAccessibleName("Arrange the town");
  await expectNoOverlap(guide, token);
  await token.click({ trial: true });
});

test("closing the guide returns focus to its icon beside keyboard shortcuts", async ({
  createActor,
}) => {
  const { page, button } = await openGuide(await createActor());
  const launcher = button("Storyteller guide");
  await expect(launcher).toHaveAttribute("aria-pressed", "true");
  await button("Skip guide").click();
  await expect(launcher).toBeFocused();
  await expect(launcher).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Tab");
  await expect(button("Open keyboard shortcuts")).toBeFocused();
});

test("Escape restores the previous panel without changing the game", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page, guide, code, button } = await openGuide(actor);
  const before = await getStorytellerSnapshot(actor, code);
  await button("Skip guide").click();
  await button("Reference").click();
  await button("Storyteller guide").click();
  await guide.getByRole("button", { name: "Next" }).click();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Character Reference" }),
  ).toBeFocused();
  expect(await getStorytellerSnapshot(actor, code)).toEqual(before);
});

test("@smoke Storytellers can use the live controls as they follow the guide", async ({
  createActor,
}) => {
  const actor = await createActor();
  const { page, code, guide, button } = await openGuide(actor);
  await expect(guide).toBeVisible();
  await expectOrbit(button("Assign Player 1"));
  await expectNoOrbit(button("Assign Player 2"));
  await expectOrbit(button("Distribute Roles"));
  await button("Close Players").click();
  await expect(page.locator(".side-sheet")).toBeHidden();
  await expect(guide).toContainText("Open Players");
  await button("Players").click();
  await button("Distribute Roles").click();
  await expect(guide).toBeHidden();
  await expectNoOrbit(page.locator(".roster-role").first());
  await button("Close Role Distribution").click();
  await expect(guide).toBeVisible();

  const name = page.getByLabel("Name for seat 1", { exact: true });
  await name.fill("Mira");
  await name.blur();
  await button("Assign Mira").click();
  await expect(
    page.getByRole("heading", { name: "Choose a Character for Mira" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(guide).toBeVisible();
  await button("Assign Mira").click();
  await button("Chef").click();
  await expect(button("Chef, Change Mira's Character")).toBeVisible();
  await expectOrbit(button("Assign Player 2"));
  await expect(button("Clear All")).toBeEnabled();
  await button("Close Players").click();
  await button("Mira, Chef. Open player controls").click();
  await expect(guide).toHaveAccessibleName("Track a player");
  await expectOrbit(button("Mira, Chef. Open player controls"));
  const status = page.locator('[data-guide-target="token"]');
  await expectOrbit(status);
  await expect(status).toBeInViewport({ ratio: 0.95 });
  await expect(status).toContainText("Dead");
  await expectOrbit(button("All Script Reminders"));
  await button("All Script Reminders").click();
  const playerMenu = page.getByRole("dialog", { name: "Mira controls" });
  await expect(button("Add Poisoned reminder to Mira")).toBeVisible();
  await expectNoOrbit(playerMenu.locator(".player-reminder-grid"));
  await playerMenu.getByRole("button", { name: "Back" }).click();
  await page
    .getByRole("group", { name: "Life Status" })
    .getByRole("button", { name: "Dead" })
    .click();
  await expect(page.getByRole("group", { name: "Ghost Vote" })).toBeVisible();
  await expect(status).toContainText("Used");
  await expect(status).toBeInViewport({ ratio: 0.95 });
  await expect(guide).toContainText("Ghost Vote");
  await button("Used").click();
  await expect(guide).toContainText("has used their ghost vote");
  await expect(guide).toContainText("Available");
  await button("Available").click();
  await expect(guide).toContainText("Ghost Vote to Used");

  await button("Info").click();
  await expect(guide).toHaveAccessibleName("Share information in person");
  await expectOrbit(button("You are"));
  await button("You are").click();
  await button("Monk").click();
  await expect(button("Return to Grimoire")).toBeVisible();
  await expect(guide).toBeHidden();
  await button("Return to Grimoire").click();
  await button("Tap again to show the Grimoire").click();
  await guide.getByRole("button", { name: "Next" }).click();
  await expect(guide).toHaveAccessibleName("Run the first night");
  await expectOrbit(button("Begin Night 1"));
  await button("Begin Night 1").click();
  await expect(guide).toHaveAccessibleName("Follow the night order");
  await expect(guide).toContainText("Begin Day 1");
  const order = page.locator(".night-order-index");
  await expectOrbit(order.first());
  await order.first().click();
  await expectOrbit(order.nth(1));
  await expect(order.nth(1)).toBeInViewport({ ratio: 0.95 });
  await guide.getByRole("button", { name: "Finish guide" }).click();
  await button("Players").click();
  await expectNoOrbit(button("Assign Player 2"));
  await expect
    .poll(async () => {
      const snapshot = await getStorytellerSnapshot(actor, code);
      return snapshot.seats.find((seat) => seat.playerName === "Mira");
    })
    .toMatchObject({ roleId: "chef", alive: false });
});

test("@smoke Reference pauses the guide and Game follows the visible controls", async ({
  createActor,
}) => {
  const { page, guide, button } = await openGuide(await createActor());
  await guide.getByRole("button", { name: "Next" }).click();
  const menu = page.getByRole("dialog", { name: "Player 1 controls" });
  await expect(menu).toBeVisible();
  await button("Reference").click();
  await expect(guide).toBeHidden();
  await expect(menu).toBeHidden();
  await button("Close Character Reference").click();
  await expect(menu).toBeVisible();
  await expect(guide).toHaveAccessibleName("Track a player");
  await button("Game").click();
  const night = page.getByRole("tab", { name: "Night order" });
  await page.getByRole("tab", { name: "History" }).click();
  await expect(guide).toHaveAccessibleName("Review game history");
  await expect(guide).not.toContainText("Begin");
  await expectOrbit(night);
  await button("Reference").click();
  await expect(guide).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(guide).toHaveAccessibleName("Review game history");
  await expectOrbit(night);
  await night.click();
  await expectOrbit(button("Begin Night 1"));
  await button("Start mid-game").click();
  await expect(guide).toContainText("Start tracking");
  await expect(guide).not.toContainText("Begin");
  await expectOrbit(button("Start tracking"));
  await expectNoOrbit(page.locator(".night-order-index").first());
  await button("Cancel").click();
  await expect(guide).toContainText("Begin Night 1");
  await button("Start mid-game").click();
  await page.getByLabel("Number", { exact: true }).fill("3");
  await button("Reference").click();
  await expect(guide).toBeHidden();
  await button("Reference").click();
  await expect(guide).toContainText("Start tracking");
  await expect(page.getByLabel("Number", { exact: true })).toHaveValue("3");
  await button("Start tracking").click();
  await expect(guide).toContainText("Begin Day 3");
  await expectOrbit(button("Begin Day 3"));
  await button("Close Game").click();
  await expect(guide).toContainText("Open Game");
  await expect(guide).not.toContainText("Begin");
});

test("@smoke distributing roles keeps Players open and points the guide to in-play reminders", async ({
  createActor,
}) => {
  const { page, guide } = await openGuide(await createActor());
  const distribute = page.getByRole("button", { name: "Distribute Roles" });
  await distribute.click();
  const picker = page.getByRole("dialog", { name: "Distribute Roles" });
  for (const name of ["Chef", "Monk", "Empath", "Poisoner", "Imp"]) {
    await picker.getByRole("button", { name, exact: true }).click();
  }
  await picker.getByRole("button", { name: "Distribute Roles" }).click();

  await expect(guide).toBeVisible();
  await expect(guide.locator("#guide-description")).toHaveText(
    "Select a character to manually reassign.",
  );
  const firstRole = page.getByRole("button", {
    name: "Change Player 1's Character",
  });
  await expect(firstRole).toBeVisible();
  await expectOrbit(firstRole);
  await expectNoOrbit(distribute);
  await guide.getByRole("button", { name: "Next" }).click();
  const grid = page.locator(".player-menu-reminders .player-reminder-grid");
  const all = page.getByRole("button", { name: "All Script Reminders" });
  await expectOrbit(grid);
  await expect(grid).toBeInViewport({ ratio: 0.95 });
  await expectNoOrbit(all);
  await grid
    .getByRole("button", { name: "Add Poisoned reminder to Player 1" })
    .click();
  await expect(
    page.getByRole("button", { name: "Poisoned reminder on Player 1" }),
  ).toBeVisible();
});

test("@smoke the guide uses a single orbit on buttons and tokens unless motion is reduced", async ({
  createActor,
}) => {
  const { page } = await openGuide(await createActor());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const assign = page.getByRole("button", { name: "Assign Player 1" });
  await expectOrbit(assign);
  await expect(assign).toHaveCSS("outline-style", "none");
  await expect(assign).toHaveCSS("box-shadow", "none", ring);
  // The SVG animates inside a background image. Verify that its pixels move.
  const box = (await assign.boundingBox())!;
  const clip = {
    x: box.x - 5,
    y: box.y - 5,
    width: box.width + 10,
    height: box.height + 10,
  };
  const frame = await page.screenshot({ clip });
  await expect
    .poll(async () => !(await page.screenshot({ clip })).equals(frame))
    .toBe(true);

  await page.locator(".storyteller-guide .guide-next").click();
  const token = page.locator(".player-token.is-selected");
  const reminders = page.getByRole("button", { name: "All Script Reminders" });
  await expect(token).toHaveCSS(
    "background-image",
    /guide-orbit\.svg#round/,
    ring,
  );
  await expectNoOrbit(page.locator(".player-token:not(.is-selected)").first());
  await expectOrbit(reminders);
  for (const target of [token, reminders]) {
    await expect(target).toHaveCSS("outline-style", "none");
    await expect(target).toHaveCSS("pointer-events", "none", ring);
  }

  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const target of [token, reminders]) {
    await expectNoOrbit(target);
    await expect(target).toHaveCSS("outline-style", "solid");
    await expect(target).toHaveCSS("outline-color", "rgb(56, 50, 63)");
  }
});
