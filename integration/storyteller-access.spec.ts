import {
  type Actor,
  createGameViaApi,
  expect,
  getStorytellerSnapshot,
  joinGameViaApi,
  patchStorytellerViaApi,
  rotateStorytellerIfPrompted,
  test,
} from "./fixtures/multiplayer";

test("@smoke storytellers can continue through a temporary access block and sync in order", async ({
  createActor,
}) => {
  const actor = await createActor({
    ignoredClientErrors: [/Failed to load resource.*403/],
  });
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  await page.goto(`/game/${snapshot.game.joinCode}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  await page.getByRole("button", { name: "Game", exact: true }).click();

  let blocked = true;
  let writes = 0;
  await page.route("**/api/storyteller**", async (route) => {
    if (route.request().method() === "PATCH") writes++;
    if (!blocked) return route.continue();
    await route.fulfill({
      status: 403,
      contentType: "text/html",
      body: "<html>Forbidden</html>",
    });
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Sync paused")).toBeVisible();
  blocked = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Sync paused")).toBeHidden();

  blocked = true;
  await page.getByRole("button", { name: "Begin Night 1" }).click();
  const notice = page.locator(".grimoire-sync");
  await expect(notice).toContainText("1 change pending");
  const noticeBox = await notice.boundingBox();
  for (const surface of [".grimoire-board", ".side-sheet", ".global-dock"]) {
    const box = await page.locator(surface).boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(noticeBox!.y + noticeBox!.height);
  }
  await page.getByRole("button", { name: "Begin Day 1" }).click();
  await expect(notice).toContainText("2 changes pending");
  const retry = notice.getByRole("button", { name: "Retry" });
  await retry.click();
  await expect(retry).toBeEnabled();
  await expect(page.locator(".toolbar-phase")).toHaveText("Day 1");
  expect(writes).toBe(1);

  blocked = false;
  await retry.click();
  await expect(notice).toHaveText("All changes synced");
  expect(writes).toBe(3);
  const saved = await getStorytellerSnapshot(actor, snapshot.game.joinCode);
  expect(saved.game.phase).toBe("day");
  expect(
    saved.events
      .filter((event) => event.kind === "phase_started")
      .map((event) => event.phase),
  ).toEqual(["day", "night"]);
});

async function openChefControls(actor: Actor) {
  const { page } = actor;
  const { snapshot } = await createGameViaApi(actor);
  const code = snapshot.game.joinCode;
  const seat = snapshot.seats[0]!;
  const seed = await patchStorytellerViaApi(
    actor,
    code,
    snapshot.game.version,
    {
      seats: snapshot.seats.map((s) =>
        s.id === seat.id ? { ...s, roleId: "chef" } : s,
      ),
    },
  );
  expect(seed.ok()).toBe(true);
  await page.goto(`/game/${code}/storyteller`);
  await rotateStorytellerIfPrompted(page);
  if (test.info().project.use.isMobile) {
    await expect(page.locator(".grimoire-board")).toHaveClass(
      /is-compact-layout/,
    );
  }
  await page
    .getByRole("button", {
      name: `${seat.playerName}, Chef. Open player controls`,
    })
    .click();
  return { code, seat };
}

async function markChefDead(page: Actor["page"]) {
  await page
    .getByRole("group", { name: "Life Status" })
    .getByRole("button", { name: "Dead" })
    .click();
  await page.keyboard.press("Escape");
  return page.locator(".grimoire-sync");
}

function pendingEditCount(page: Actor["page"]) {
  return page.evaluate(
    () =>
      Object.keys(localStorage).filter((key) => key.startsWith("botc:pending:"))
        .length,
  );
}

test("@smoke offline edits survive a reload and reconnect without overwriting a new player", async ({
  createActor,
}) => {
  const actor = await createActor({
    ignoredClientErrors: [
      /Failed to load resource.*(INTERNET_DISCONNECTED|offline|Internet connection|network connection)/i,
    ],
  });
  const player = await createActor();
  const { page } = actor;
  const { code, seat } = await openChefControls(actor);
  let offline = true;
  await page.route("**/api/storyteller**", (route) =>
    offline ? route.abort("internetdisconnected") : route.continue(),
  );
  const notice = await markChefDead(page);
  await expect(notice).toContainText("Offline");
  await expect(
    notice.getByText("1 change will sync when you reconnect"),
  ).toBeVisible();
  const retry = notice.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 480, height: 300 });
  await expect(notice.getByText("1 change saved on this device")).toBeVisible();
  const banner = await notice.boundingBox();
  const action = await retry.boundingBox();
  const dock = await page.locator(".global-dock").boundingBox();
  const rightInset = banner!.x + banner!.width - (action!.x + action!.width);
  expect(rightInset).toBeGreaterThanOrEqual(0);
  expect(rightInset).toBeLessThan(32);
  expect(dock!.y).toBeGreaterThanOrEqual(banner!.y + banner!.height);
  await page.setViewportSize(viewport);
  await page.getByRole("button", { name: "Game", exact: true }).click();
  await page.getByRole("button", { name: "Begin Night 1" }).click();
  await expect(
    notice.getByText("2 changes will sync when you reconnect"),
  ).toBeVisible();

  const joined = await joinGameViaApi(player, code, "Maya");
  expect(joined.seatId).toBe(seat.id);
  await page.reload();
  await expect(notice).toContainText("Offline");
  await expect(
    notice.getByText("2 changes will sync when you reconnect"),
  ).toBeVisible();
  await expect(page.locator(".toolbar-phase")).toHaveText("Night 1");
  await expect(
    page.getByRole("button", { name: "Maya, Chef. Open player controls" }),
  ).toBeVisible();
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(notice).toHaveText("All changes synced");
  const saved = await getStorytellerSnapshot(actor, code);
  expect(saved.seats.find((s) => s.id === seat.id)).toMatchObject({
    claimedByPlayer: true,
    playerName: "Maya",
    alive: false,
    roleId: "chef",
  });
  expect(saved.game.phase).toBe("night");
  expect(saved.game.version).toBe(joined.snapshot.game.version + 2);
  expect(await pendingEditCount(page)).toBe(0);
});

test("@smoke one unsynced edit needs no decision and other changes still save", async ({
  createActor,
}) => {
  const actor = await createActor({
    ignoredClientErrors: [/Failed to load resource.*400/],
  });
  const { page } = actor;
  const { code } = await openChefControls(actor);
  let rejected = 0;
  await page.route("**/api/storyteller**", (route) => {
    const request = route.request();
    if (request.method() !== "PATCH") return route.continue();
    const patch = request.postDataJSON() as { seats?: unknown[] };
    if (!patch.seats) return route.continue();
    rejected++;
    return route.fulfill({
      status: 400,
      json: {
        error: {
          code: "invalid_input",
          message: "Invalid edit",
          retryable: false,
        },
      },
    });
  });
  const notice = await markChefDead(page);
  await expect(notice).toContainText("Attempting to sync");
  await expect(notice.getByRole("button")).toHaveCount(0);
  expect(rejected).toBe(2);
  await page.getByRole("button", { name: "Game", exact: true }).click();
  await page.getByRole("button", { name: "Begin Night 1" }).click();
  await expect
    .poll(async () => (await getStorytellerSnapshot(actor, code)).game.phase)
    .toBe("night");
  await expect(notice).toContainText("Saved locally");
  // The phase can be visible on the server before the PATCH response arrives.
  await expect.poll(() => pendingEditCount(page)).toBe(1);
  expect(rejected).toBe(2);
});
