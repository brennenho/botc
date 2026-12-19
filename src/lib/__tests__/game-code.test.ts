import { describe, expect, it } from "vitest";

import {
  formatGameCodeInput,
  isValidGameCode,
  normalizeGameCode,
} from "@/lib/game-code";

describe("game codes", () => {
  it("normalizes user-entered codes for URLs, cookies, and lookups", () => {
    expect(normalizeGameCode("  gptar2 ")).toBe("GPTAR2");
  });

  it("keeps the first six allowed characters when editing a code", () => {
    expect(formatGameCodeInput(" abc234 ")).toBe("ABC234");
    expect(formatGameCodeInput("a-i0b1o c2345")).toBe("ABC234");
    expect(formatGameCodeInput("iO01")).toBe("");
  });

  it("validates the human-readable game-code alphabet", () => {
    expect(isValidGameCode(" gptar2 ")).toBe(true);
    expect(isValidGameCode("ABC1O0")).toBe(false);
    expect(isValidGameCode("ABC2345")).toBe(false);
    expect(isValidGameCode("SHORT")).toBe(false);
  });
});
