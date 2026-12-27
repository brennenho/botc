import AxeBuilder from "@axe-core/playwright";

import type { StorytellerSnapshot } from "../src/lib/game-data/types";
import {
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  patchStorytellerViaApi,
  responseJson,
  test,
} from "./fixtures/multiplayer";

for (const conflict of ["another placement", "target removal"] as const) {
  test(`Night Order reflects the saved Poisoned target after ${conflict}`, async ({
    createActor,
  }) => {
    const actor = await createActor({
      ignoredClientErrors: [/409 \(Conflict\)/],
    });
    const { page } = actor;
    const { snapshot } = await createGameViaApi(actor, { playerCount: 7 });
    const { joinCode, version } = snapshot.game;
    const target = snapshot.seats.at(-1)!;
    await page.goto(`/game/${joinCode}/storyteller`);
    await page.getByRole("button", { name: "Game", exact: true }).click();
    const night = page.getByRole("dialog", { name: "Game" });
    await night.getByRole("button", { name: "All", exact: true }).click();
    await night.getByRole("button", { name: /^Place Poisoned on/ }).click();

    // Let a competing write reach the real server before the first placement.
    await page.route(
      "**/api/storyteller",
      async (route) => {
        const competing = {
          id: crypto.randomUUID(),
          seatId: snapshot.seats[2]!.id,
          tokenType: "reminder" as const,
          roleId: "poisoner",
          label: "Poisoned",
          position: 0,
          metadata: {},
        };
        const patch =
          conflict === "target removal"
            ? { seats: snapshot.seats.slice(0, -1) }
            : { gameTokens: [competing] };
        const other = await patchStorytellerViaApi(
          actor,
          joinCode,
          version,
          patch,
        );
        expect(other.status()).toBe(200);
        await route.continue();
      },
      { times: 1 },
    );

    const rejected = page.waitForResponse(
      (r) => r.request().method() === "PATCH" && r.status() === 409,
    );
    const players = page.locator(".canvas-player-position .player-token");
    await players.last().click();
    await rejected;
    const step = night.getByRole("button", { name: /Poisoner/ });
    if (conflict === "target removal") {
      await expect(players).toHaveCount(6);
      await expect(step).toHaveAttribute("aria-pressed", "false");
    } else {
      await expect
        .poll(async () => {
          const saved = await getStorytellerSnapshot(actor, joinCode);
          return saved.gameTokens;
        })
        .toMatchObject([{ label: "Poisoned", seatId: target.id }]);
      await expect(step).toHaveAttribute("aria-pressed", "true");
    }
  });
}

test("@tablet reminder placement yields the full board and restores Night Order", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const created = await createGameViaApi(storyteller, { playerCount: 7 });
  const snapshot = created.snapshot;
  const joinCode = snapshot.game.joinCode;
  const poisonerSeat = snapshot.seats[0]!;
  const update = await patchStorytellerViaApi(
    storyteller,
    joinCode,
    snapshot.game.version,
    {
      seats: snapshot.seats.map((seat) =>
        seat.id === poisonerSeat.id
          ? { ...seat, roleId: "poisoner", alignment: "evil" }
          : seat,
      ),
    },
  );
  expect(update.status()).toBe(200);
  await responseJson<{ snapshot: StorytellerSnapshot }>(update);

  await storyteller.page.goto(`/game/${joinCode}/storyteller`);
  const gameTab = storyteller.page.getByRole("button", {
    name: "Game",
    exact: true,
  });
  await gameTab.click();

  const sideSheet = storyteller.page.locator(".side-sheet");
  const nightOrder = storyteller.page.getByRole("dialog", {
    name: "Game",
  });
  await expect(nightOrder).toBeVisible();
  await nightOrder.getByRole("button", { name: "All" }).click();

  const reminderAction = nightOrder.getByRole("button", {
    name: /^Place Poisoned on the chosen player\./,
  });
  const poisonerStep = nightOrder.getByRole("button", { name: /Poisoner/ });
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");
  const nightOrderList = nightOrder.locator(".night-order-list");
  await reminderAction.evaluate((button) => {
    const list = button.closest(".night-order-list");
    const row = button.closest(".night-order-row");
    if (!list || !row) return;
    list.scrollTop = Math.max(
      1,
      Math.min(
        list.scrollTop +
          row.getBoundingClientRect().top -
          list.getBoundingClientRect().top -
          80,
        list.scrollHeight - list.clientHeight,
      ),
    );
  });
  const scrollTopBeforePlacement = await nightOrderList.evaluate(
    (list) => list.scrollTop,
  );
  expect(scrollTopBeforePlacement).toBeGreaterThan(0);
  await nightOrder.getByRole("tab", { name: "History" }).click();
  await expect(nightOrderList).toBeHidden();
  await nightOrder.getByRole("tab", { name: "Night order" }).click();
  await expect
    .poll(() => nightOrderList.evaluate((list) => list.scrollTop))
    .toBe(scrollTopBeforePlacement);

  const playerTokens = storyteller.page.locator(
    ".canvas-player-position .player-token",
  );
  const rightmostPlayer = await playerTokens.evaluateAll(
    (tokens) =>
      tokens
        .map((token, index) => {
          const bounds = token.getBoundingClientRect();
          return {
            index,
            center: bounds.left + bounds.width / 2,
            label: token.getAttribute("aria-label") ?? "",
          };
        })
        .sort((first, second) => second.center - first.center)[0],
  );
  if (!rightmostPlayer) throw new Error("No player token was rendered.");

  const sheetBoundsBeforePlacement = await sideSheet.boundingBox();
  expect(sheetBoundsBeforePlacement).not.toBeNull();
  expect(rightmostPlayer.center).toBeGreaterThan(sheetBoundsBeforePlacement!.x);

  await reminderAction.click();

  const placementDock = storyteller.page.getByRole("region", {
    name: "Place Poisoned",
  });
  await expect(placementDock).toBeFocused();
  await expect(sideSheet).toHaveAttribute("data-suspended", "");
  await expect(sideSheet).toHaveAttribute("inert", "");
  await expect(sideSheet).toHaveAttribute("aria-hidden", "true");
  await expect(gameTab).toHaveAttribute("aria-pressed", "true");
  await expect(
    storyteller.page.locator(".grimoire-panel-tabs"),
  ).not.toHaveClass(/is-sheet-open/);
  await expect
    .poll(async () => (await sideSheet.boundingBox())?.x ?? 0)
    .toBeGreaterThanOrEqual(1024);

  const targetPlayer = playerTokens.nth(rightmostPlayer.index);
  const targetPlayerName = rightmostPlayer.label.split(",", 1)[0]!;
  await targetPlayer.click();

  await expect(sideSheet).not.toHaveAttribute("data-suspended", "");
  await expect(nightOrder).toBeVisible();
  await expect(reminderAction).toBeFocused();
  await expect(reminderAction).toHaveAccessibleName(/\(1 placed\)$/);
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(() => nightOrderList.evaluate((list) => list.scrollTop))
    .toBe(scrollTopBeforePlacement);
  await expect(
    storyteller.page.getByRole("button", {
      name: `Poisoned reminder on ${targetPlayerName}`,
    }),
  ).toBeVisible();

  const reminderCount = await storyteller.page
    .locator('[aria-label^="Poisoned reminder on"]')
    .count();

  await poisonerStep.click();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");
  await reminderAction.click();
  await storyteller.page
    .getByRole("button", { name: "Cancel Reminder Placement" })
    .click();
  await expect(sideSheet).not.toHaveAttribute("data-suspended", "");
  await expect(reminderAction).toBeFocused();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");
  await expect(
    storyteller.page.locator('[aria-label^="Poisoned reminder on"]'),
  ).toHaveCount(reminderCount);

  await reminderAction.click();
  await storyteller.page.keyboard.press("Escape");
  await expect(sideSheet).not.toHaveAttribute("data-suspended", "");
  await expect(reminderAction).toBeFocused();

  await reminderAction.click();
  await gameTab.click();
  await expect(nightOrder).toBeVisible();
  await expect(gameTab).toHaveAttribute("aria-pressed", "true");
  await expect(reminderAction).toBeFocused();

  // The only copy is already on this player, so nothing gets placed.
  await reminderAction.click();
  await targetPlayer.click();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");

  await sideSheet.getByRole("button", { name: "Pin Sheet" }).click();
  await reminderAction.click();
  await expect(sideSheet).not.toHaveAttribute("data-suspended", "");
  await expect(nightOrder).toBeVisible();
  await expect(placementDock).toHaveClass(/is-sheet-adjacent/);
  await storyteller.page
    .getByRole("button", { name: "Cancel Reminder Placement" })
    .click();
  await expect(reminderAction).toBeFocused();

  // A pinned sheet can change scope while the Storyteller picks a target.
  await nightOrder.getByRole("button", { name: "Alive" }).click();
  await reminderAction.click();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");
  await nightOrder.getByRole("button", { name: "All" }).click();
  await playerTokens.nth(rightmostPlayer.index === 0 ? 1 : 0).click();
  await expect(placementDock).toBeHidden();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "false");
  await nightOrder.getByRole("button", { name: "Alive" }).click();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "true");
  await storyteller.page.reload();
  await gameTab.click();
  await expect(poisonerStep).toHaveAttribute("aria-pressed", "true");
});

test("@smoke @tablet setup reminders switch to the compact picker only when they no longer fit", async ({
  createActor,
  browserName,
}) => {
  const actor = await createActor({ viewport: { width: 1440, height: 900 } });
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor, { playerCount: 7 });
  const { joinCode, version } = snapshot.game;
  const update = await patchStorytellerViaApi(actor, joinCode, version, {
    seats: snapshot.seats.map((seat, i) => ({
      ...seat,
      roleId:
        ["poisoner", "washerwoman", "investigator", "fortuneteller"][i] ?? null,
      alignment: i === 0 ? "evil" : "good",
    })),
  });
  expect(update.status()).toBe(200);
  await page.goto(`/game/${joinCode}/storyteller`);
  const reminders = page.getByRole("complementary", {
    name: "Missing setup reminders",
  });
  const tokens = reminders.getByRole("button", { name: /^Place / });
  const summary = page.getByRole("button", { name: "Missing reminders 5" });
  await expect(tokens).toHaveCount(5);
  await expect(tokens.last()).toBeInViewport({ ratio: 0.99 });

  // At the same board width, the town can leave just a corner or the full bottom row.
  await page.setViewportSize({ width: 800, height: 760 });
  await expect(summary).toBeVisible();
  await expect(tokens).toHaveCount(0);
  await page.setViewportSize({ width: 800, height: 390 });
  await expect(summary).toBeHidden();
  await expect(tokens.last()).toBeInViewport({ ratio: 0.99 });

  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole("button", { name: "Game", exact: true }).click();
  await page.getByRole("button", { name: "Pin Sheet" }).click();

  const bluffs = page.getByRole("button", { name: "Demon bluffs" });
  await expect(summary).toBeVisible();
  await expect(bluffs).toBeVisible();
  const place = page.getByRole("button", { name: /^Place Poisoned on/ });
  await place.click();
  await expect(
    page.getByRole("region", { name: "Place Poisoned" }),
  ).toBeFocused();
  await expect(summary).toBeHidden();
  await expect(bluffs).toBeHidden();
  await page.getByRole("button", { name: "Cancel Reminder Placement" }).click();
  await expect(place).toBeFocused();
  await expect(bluffs).toBeVisible();

  const toggleBounds = await summary.boundingBox();
  await summary.click();
  await expect(bluffs).toBeHidden();
  await expect(tokens.last()).toBeInViewport({ ratio: 0.99 });
  expect(await summary.boundingBox()).toEqual(toggleBounds);

  // At this width the last reminder starts partially outside the picker.
  await page.setViewportSize({ width: 720, height: 360 });
  await tokens.nth(3).focus();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(tokens.last()).toBeFocused();
  await expect(tokens.last()).toBeInViewport({ ratio: 0.99 });

  const wrong = page.getByRole("button", {
    name: /^Place Wrong reminder from Investigator/,
  });
  await wrong.click();
  await expect(page.getByRole("region", { name: "Place Wrong" })).toBeFocused();
  await expect(bluffs).toBeHidden();
  await expect(wrong).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(wrong).toBeFocused();
  await expect(bluffs).toBeVisible();

  // Choosing a setup reminder closes Game. Reopening it restores the picker.
  await page.getByRole("button", { name: "Game", exact: true }).click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  // Reminders must leave the tab order as soon as the picker closes.
  await summary.press("Enter");
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(bluffs).toBeFocused();
  await expect(bluffs).toBeVisible();
});

test("@tablet missing setup reminders can be placed directly on the board", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  await storyteller.page.setViewportSize({ width: 1024, height: 768 });
  const created = await createGameViaApi(storyteller, { playerCount: 7 });
  const snapshot = created.snapshot;
  const joinCode = snapshot.game.joinCode;
  const washerwomanSeat = snapshot.seats[0]!;
  const update = await patchStorytellerViaApi(
    storyteller,
    joinCode,
    snapshot.game.version,
    {
      seats: snapshot.seats.map((seat) =>
        seat.id === washerwomanSeat.id
          ? { ...seat, roleId: "washerwoman", alignment: "good" }
          : seat,
      ),
    },
  );
  expect(update.status()).toBe(200);
  await responseJson<{ snapshot: StorytellerSnapshot }>(update);

  await storyteller.page.goto(`/game/${joinCode}/storyteller`);

  const observer = await storyteller.context.newPage();
  await observer.goto(`/game/${joinCode}/storyteller`);
  await observer.getByRole("button", { name: "Game", exact: true }).click();
  await observer.getByRole("tab", { name: "History" }).click();
  const timeline = observer.getByRole("list", { name: "Game history" });
  const setup = timeline.getByRole("list", { name: "Setup events" });
  const assignment = `${washerwomanSeat.playerName} was assigned the Washerwoman`;
  await expect(setup.getByRole("listitem")).toContainText([assignment]);

  const reminders = storyteller.page.getByRole("complementary", {
    name: "Missing setup reminders",
  });
  await expect(reminders).toBeVisible();
  const reminderBounds = await reminders.boundingBox();
  if (!reminderBounds) throw new Error("Missing reminder group has no bounds.");
  const overlappingPlayers = await storyteller.page
    .locator(".canvas-player-position .player-token")
    .evaluateAll(
      (players, warningBounds) =>
        players.flatMap((player) => {
          const playerBounds = player.getBoundingClientRect();
          const overlaps =
            warningBounds.x < playerBounds.right &&
            warningBounds.x + warningBounds.width > playerBounds.left &&
            warningBounds.y < playerBounds.bottom &&
            warningBounds.y + warningBounds.height > playerBounds.top;
          return overlaps ? [player.getAttribute("aria-label")] : [];
        }),
      reminderBounds,
    );
  expect(overlappingPlayers).toEqual([]);

  const townsfolkAction = storyteller.page.getByRole("button", {
    name: "Place Townsfolk reminder from Washerwoman; 1 copy missing",
  });
  await expect(townsfolkAction).toBeVisible();
  const accessibilityResults = await new AxeBuilder({ page: storyteller.page })
    .include(".board-setup-warning")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibilityResults.violations).toEqual([]);
  await townsfolkAction.click();

  const placementDock = storyteller.page.getByRole("region", {
    name: "Place Townsfolk",
  });
  await expect(placementDock).toBeFocused();
  await expect(
    placementDock.getByRole("heading", { name: "Choose a player" }),
  ).toBeVisible();
  await expect(placementDock.getByText("Townsfolk")).toBeVisible();
  await expect(placementDock.getByText("Washerwoman")).toBeVisible();
  await expect(reminders).toBeHidden();
  await expect(townsfolkAction).not.toBeVisible();

  const targetPlayer = storyteller.page
    .locator(".canvas-player-position .player-token")
    .nth(1);
  const targetPlayerLabel = await targetPlayer.getAttribute("aria-label");
  const targetPlayerName = targetPlayerLabel?.split(",", 1)[0];
  if (!targetPlayerName)
    throw new Error("Target player has no accessible name.");
  await targetPlayer.click();

  await expect(
    storyteller.page.getByRole("button", {
      name: `Townsfolk reminder on ${targetPlayerName}`,
    }),
  ).toBeVisible();
  await expect(reminders).toBeVisible();
  await expect(townsfolkAction).toHaveCount(0);

  const wrongAction = storyteller.page.getByRole("button", {
    name: "Place Wrong reminder from Washerwoman; 1 copy missing",
  });
  await wrongAction.click();
  await storyteller.page.keyboard.press("Escape");
  await expect(wrongAction).toBeFocused();
  await expect(
    storyteller.page.locator('[aria-label^="Wrong reminder on"]'),
  ).toHaveCount(0);

  await expect(setup.getByRole("listitem")).toContainText(
    [`Townsfolk Added to ${targetPlayerName}`, assignment],
    { timeout: 20_000 },
  );
  await expect(setup.locator(".reminder-token-face img")).toBeVisible();
  const order = observer.getByRole("combobox", { name: "History order" });
  await expect(order).toHaveText("Newest first");
  await order.click();
  await observer.getByRole("option", { name: "Oldest first" }).click();

  const game = storyteller.page.getByRole("button", {
    name: "Game",
    exact: true,
  });
  await game.click();
  await expect(
    storyteller.page
      .getByRole("dialog", { name: "Game" })
      .getByRole("button", { name: /Washerwoman/ }),
  ).toHaveAttribute("aria-pressed", "false");
  await storyteller.page.getByRole("button", { name: "Begin Night 1" }).click();
  await game.click();

  await storyteller.page
    .getByRole("button", { name: `Townsfolk reminder on ${targetPlayerName}` })
    .click();
  await storyteller.page
    .getByRole("button", { name: "Remove Reminder", exact: true })
    .click();
  await storyteller.page
    .getByRole("button", { name: "Click Again to Remove", exact: true })
    .click();
  const night = timeline.getByRole("list", { name: "Night 1 events" });
  await expect(night.getByRole("listitem")).toContainText(
    `Townsfolk Removed from ${targetPlayerName}`,
    { timeout: 20_000 },
  );
  const historyRows = timeline
    .getByRole("heading")
    .or(night.getByRole("listitem"))
    .or(setup.getByRole("listitem"));
  const newestFirst = [
    /Townsfolk Removed from/,
    "Night 1",
    /Townsfolk Added to/,
    /was assigned the Washerwoman/,
    "Setup",
  ];
  await expect(historyRows).toHaveText([...newestFirst].reverse());
  await order.click();
  await observer.getByRole("option", { name: "Newest first" }).click();
  await expect(historyRows).toHaveText(newestFirst);
});
