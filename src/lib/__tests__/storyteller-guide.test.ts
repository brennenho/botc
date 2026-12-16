// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  sessionStorage.clear();
  localStorage.clear();
});

it("discards the offer if the next board is a different game", async () => {
  const guide = await import("@/lib/storyteller-guide");
  guide.offerStorytellerGuide("ABC234");
  expect(guide.takeStorytellerGuideOffer("DEF567")).toBe(false);
  expect(guide.takeStorytellerGuideOffer("ABC234")).toBe(false);
});

it("keeps the one-time offer and dismissal in memory if writes fail", async () => {
  const guide = await import("@/lib/storyteller-guide");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  guide.offerStorytellerGuide("ABC234");
  expect(guide.takeStorytellerGuideOffer("ABC234")).toBe(true);
  expect(guide.takeStorytellerGuideOffer("ABC234")).toBe(false);
  guide.dismissStorytellerGuide();
  guide.offerStorytellerGuide("DEF567");
  expect(guide.takeStorytellerGuideOffer("DEF567")).toBe(false);
});
