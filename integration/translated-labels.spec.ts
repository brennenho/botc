import type { Locator } from "@playwright/test";

import {
  expect,
  getStorytellerSnapshot,
  patchStorytellerViaApi,
  test,
} from "./fixtures/multiplayer";

// Simulate a browser translator replacing a React-owned text node with markup.
async function translate(label: Locator, translated: string) {
  await label.evaluate((element, text) => {
    const node = document
      .createTreeWalker(element, NodeFilter.SHOW_TEXT)
      .nextNode();
    if (!(node instanceof Text)) throw new Error("Missing label");
    const wrapper = document.createElement("font");
    wrapper.textContent = text;
    node.replaceWith(wrapper);
  }, translated);
}

test("@smoke translated labels survive entry and live player updates", async ({
  browserName,
  createActor,
}) => {
  test.slow(
    browserName === "webkit",
    "Two separate browsers create and join a game.",
  );
  const storyteller = await createActor();
  const home = storyteller.page;
  await home.goto("/");
  await home.getByRole("button", { name: /^Storyteller/ }).click();
  await translate(
    home.getByRole("button", { name: "Open grimoire" }),
    "Abrir grimorio",
  );
  await home.getByRole("button", { name: "Abrir grimorio" }).click();
  await home.waitForURL(/\/game\/[^/]+\/storyteller$/);
  const code = new URL(home.url()).pathname.split("/")[2]!;

  const { page } = await createActor();
  await page.goto(`/join/${code}`);
  const name = page.getByLabel("Your name");
  await expect(name).toBeFocused();
  await name.fill("Mei");
  await expect(page.getByRole("button", { name: "Join game" })).toBeEnabled();
  await translate(page.getByRole("button", { name: "Join game" }), "Unirse");
  await page.getByRole("button", { name: "Unirse" }).click();
  await page.waitForURL(/\/player\/[^/]+$/);

  await translate(page.getByText("Setup", { exact: true }), "Thiết lập");
  await translate(page.getByText("Alive", { exact: true }), "Còn sống");
  const { game, seats } = await getStorytellerSnapshot(storyteller, code);
  const response = await patchStorytellerViaApi(
    storyteller,
    code,
    game.version,
    {
      phase: "night",
      seats: seats.map((seat) =>
        seat.claimedByPlayer ? { ...seat, alive: false } : seat,
      ),
    },
  );
  expect(response.status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".toolbar-phase")).toHaveText("Night 1");
  await expect(page.getByLabel("Your Status")).toContainText("Dead");
});
