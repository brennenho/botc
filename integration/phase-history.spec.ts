import {
  createGameViaApi,
  expect,
  getPlayerSnapshot,
  joinGameViaApi,
  test,
} from "./fixtures/multiplayer";

test("@tablet Game keeps its active tab while closing and Hide removes it immediately", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { snapshot } = await createGameViaApi(storyteller);
  const { page } = storyteller;
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  const game = page.getByRole("button", { name: "Game", exact: true });
  await game.click();
  await page.getByRole("tab", { name: "History" }).click();

  // Hold the exit so the assertions don't race the 200ms slide.
  await page.addStyleTag({
    content: ".side-sheet[data-ending-style] { transition-delay: 30s }",
  });
  await game.click();
  const closing = page.locator(".side-sheet[data-ending-style]");
  await expect(closing.locator(".modal-heading")).toHaveText("Game");
  await expect(closing.getByText("No game events yet.")).toBeVisible();

  await page.getByRole("switch", { name: "Hide" }).click();
  await expect(page.locator(".side-sheet")).toHaveCount(0);
});

test("@tablet Night order keeps its place when the storyteller returns to Game", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { snapshot } = await createGameViaApi(storyteller);
  const { page } = storyteller;
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  const game = page.getByRole("button", { name: "Game", exact: true });
  await game.click();
  await page.getByRole("button", { name: "All", exact: true }).click();

  const checklist = page.locator(".night-order-list");
  const position = await checklist.evaluate((list) => {
    list.scrollTop = 250;
    return list.scrollTop;
  });
  expect(position).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Players", exact: true }).click();
  await game.click();
  await expect(checklist).toHaveJSProperty("scrollTop", position);

  await game.click();
  await expect(page.locator(".side-sheet")).toHaveCount(0);
  await game.click();
  await expect(checklist).toHaveJSProperty("scrollTop", position);
});

test("@tablet advancing and stepping back update open history and player views", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const { context, page } = storyteller;
  const { snapshot } = await createGameViaApi(storyteller);
  const code = snapshot.game.joinCode;
  const path = `/game/${code}/storyteller`;
  const player = await createActor({ viewport: { width: 390, height: 844 } });
  const { seatId } = await joinGameViaApi(player, code, "Mei");
  await player.page.goto(`/game/${code}/player/${seatId}`);
  const playerEdition = player.page.locator(".toolbar-edition");
  await expect(playerEdition.getByText("Setup", { exact: true })).toBeVisible();
  await expect(playerEdition.locator("svg")).toHaveCount(0);
  const observer = await context.newPage();
  for (const tab of [page, observer]) {
    await tab.goto(path);
    await tab.getByRole("button", { name: "Game", exact: true }).click();
  }
  await observer.getByRole("tab", { name: "History" }).click();
  await expect(observer.getByText("No game events yet.")).toBeVisible();
  await page.getByRole("button", { name: "Begin Night 1" }).click();
  await page.getByRole("button", { name: "Begin Day 1" }).click();
  await expect(
    observer.getByRole("list", { name: "Game history" }).getByRole("heading"),
  ).toHaveText(["Day 1", "Night 1"], { timeout: 20_000 });
  await expect(playerEdition.getByText("Day 1", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  const sun = playerEdition.locator(".lucide-sun");
  const moon = playerEdition.locator(".lucide-moon");
  await expect(sun).toHaveCSS("opacity", "1");
  await expect(moon).toHaveCSS("opacity", "0");
  const phaseLabel = playerEdition.locator(".toolbar-phase");
  const dayColor = await phaseLabel.evaluate(
    (label) => getComputedStyle(label).color,
  );
  const playerBoard = player.page.locator(".grimoire-workspace");
  const wash = { pseudo: "before" } as const;
  await expect(playerBoard).toHaveCSS("opacity", "0", wash);
  await expect(
    observer.getByRole("button", { name: "Begin Night 2" }),
  ).toBeHidden();
  await observer.getByRole("tab", { name: "Night order" }).click();
  await expect(
    observer.getByRole("button", { name: "Begin Night 2" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to Night 1" }).click();
  await expect(playerEdition.getByText("Night 1", { exact: true })).toBeVisible(
    {
      timeout: 20_000,
    },
  );
  await expect(moon).toHaveCSS("opacity", "1");
  await expect(sun).toHaveCSS("opacity", "0");
  await expect(phaseLabel).toHaveCSS("color", dayColor);
  for (const board of [playerBoard, page.locator(".grimoire-workspace")]) {
    await expect(board).toHaveCSS("background-image", /radial-gradient/, wash);
    await expect(board).toHaveCSS("opacity", "1", wash);
  }
  await player.page.getByRole("switch", { name: "Hide" }).click();
  await expect(phaseLabel).toHaveCount(0);
  await expect(playerBoard).toHaveCSS("content", "none", wash);
});

test("@tablet Storyteller tracks phases and each night starts a fresh checklist", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const player = await createActor();
  const { snapshot } = await createGameViaApi(storyteller);
  const code = snapshot.game.joinCode;
  const { seatId } = await joinGameViaApi(player, code, "Mei");
  const { page } = storyteller;
  await page.goto(`/game/${code}/storyteller`);
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: true });
  await button("Game").click();
  const views = page.getByRole("tablist", { name: "Game views" });
  const nightOrder = views.getByRole("tab", { name: "Night order" });
  const history = views.getByRole("tab", { name: "History" });
  await expect(nightOrder).toHaveAttribute("aria-selected", "true");
  const phaseActions = page.locator(".night-phase-footer").getByRole("button");
  await expect(phaseActions).toHaveText(["Begin Night 1"]);
  await button("Begin Night 1").click();
  await button("Back to Setup").click();
  await expect(phaseActions).toHaveText(["Begin Night 1"]);
  await button("Begin Night 1").click();
  await button("Begin Day 1").click();
  await button("Begin Night 2").click();
  await expect(page.locator(".toolbar-edition")).toContainText("Night 2");
  await expect(
    page
      .getByRole("dialog", { name: "Game", exact: true })
      .locator(":scope > header"),
  ).toHaveText("Game");
  await history.click();
  const timeline = page.getByRole("list", { name: "Game history" });
  await expect(timeline.getByRole("heading")).toHaveText([
    "Night 2",
    "Day 1",
    "Night 1",
    "Returned to Setup",
    "Night 1",
  ]);
  await expect(timeline.locator(".lucide-moon")).toHaveCount(3);
  await expect(timeline.locator(".lucide-sun")).toHaveCount(1);
  await expect(timeline.locator(".lucide-undo-2")).toHaveCount(1);
  await expect(timeline.locator("time[datetime]")).toHaveCount(5);
  await history.press("ArrowLeft");
  await expect(nightOrder).toBeFocused();
  const dusk = button(/Dusk/);
  await dusk.click();
  await expect(dusk.locator("..")).toHaveClass(/is-complete/);
  await page.reload();
  await button("Game").click();
  await expect(dusk.locator("..")).toHaveClass(/is-complete/);
  await button("Begin Day 2").click();
  await button("Begin Night 3").click();
  await expect(dusk.locator("..")).not.toHaveClass(/is-complete/);
  const dawn = button(/Dawn/);
  await dawn.click();
  await button("Back to Day 2").click();
  await button("Back to Night 2").click();
  await expect(dusk.locator("..")).toHaveClass(/is-complete/);
  await expect(dawn.locator("..")).not.toHaveClass(/is-complete/);
  await history.click();
  await expect(
    page
      .getByRole("list", { name: "Game history" })
      .getByRole("heading")
      .first(),
  ).toHaveText("Returned to Night 2");
  await button("Players").click();
  await button("Game").click();
  await expect(nightOrder).toHaveAttribute("aria-selected", "true");
  await button("Begin Day 2").click();
  await button("Begin Night 3").click();
  await expect(dawn.locator("..")).toHaveClass(/is-complete/);
  await expect(button("Begin Day 3")).toBeEnabled();
  await expect(async () => {
    const { snapshot } = await getPlayerSnapshot(player, code, seatId);
    expect(snapshot.game).toMatchObject({ phase: "night", dayNumber: 3 });
    expect(snapshot).not.toHaveProperty("events");
  }).toPass({ timeout: 5_000 });
});
