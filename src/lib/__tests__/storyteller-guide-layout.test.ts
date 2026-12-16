import { describe, expect, it } from "vitest";
import { placeGuide } from "@/lib/storyteller-guide-layout";

describe("storyteller guide placement", () => {
  it("leaves room for the sync banner and toolbar above a sheet tab", () => {
    const card = placeGuide({
      anchor: { left: 340, right: 376, top: 70, bottom: 130 },
      toolbar: { left: 16, right: 330, top: 70, bottom: 122 },
      rightEdge: 340,
      topEdge: 54,
      bottomEdge: 390,
      measureHeight: () => 168,
    });
    expect(card.top).toBeGreaterThan(122);
    expect(card.top + 168).toBeLessThan(390);
  });

  it("moves below the token on tall screens", () => {
    const token = { left: 400, right: 512, top: 149, bottom: 261 };
    const card = placeGuide({
      anchor: { left: 526, right: 864, top: 12, bottom: 396 },
      token,
      rightEdge: 876,
      topEdge: 0,
      bottomEdge: 1368,
      measureHeight: () => 190,
    });
    expect(card.top).toBeGreaterThan(token.bottom);
  });

  it("uses the space below a right-hand seat when the full card would cover it", () => {
    const token = { left: 390, right: 434, top: 124, bottom: 168 };
    const card = placeGuide({
      anchor: { left: 12, right: 292, top: 12, bottom: 308 },
      token,
      rightEdge: 532,
      topEdge: 0,
      bottomEdge: 320,
      measureHeight: (_, compact) => (compact ? 120 : 184),
    });
    expect(card.left).toBeGreaterThan(292);
    expect(card.top).toBeGreaterThan(token.bottom);
    expect(card.top + 120).toBeLessThan(320);
  });
});
