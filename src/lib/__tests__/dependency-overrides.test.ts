import { expect, it } from "vitest";

import { pnpm } from "../../../package.json";

it("avoids combining global and version-specific pnpm overrides for the same package", () => {
  const selectors = Object.keys(pnpm.overrides);
  const conflicts = selectors.filter((name) =>
    selectors.some((selector) => selector.startsWith(`${name}@`)),
  );

  expect(conflicts).toEqual([]);
});
