import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";

import { syncAssets } from "../../../scripts/sync-assets.mjs";

async function temporaryAssets() {
  const dir = await mkdtemp(join(tmpdir(), "botc-assets-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

afterEach(() => vi.unstubAllGlobals());

it("downloads each resource once and uses the saved catalog for artwork", async () => {
  const dir = await temporaryAssets();
  const catalog = JSON.stringify(
    [
      { id: "chef", team: "townsfolk", edition: "tb" },
      { id: "imp", team: "demon", edition: "tb" },
      { id: "thief", team: "traveller", edition: "tb" },
    ],
    null,
    2,
  );
  const requests: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    const path = new URL(url).pathname;
    requests.push(path);
    return new Response(path === "/resources/data/roles.json" ? catalog : path);
  });

  await syncAssets(dir);

  expect(new Set(requests).size).toBe(requests.length);
  const expectedFiles = {
    "data/roles.json": catalog,
    "data/nightsheet.json": "/resources/data/nightsheet.json",
    "data/jinxes.json": "/resources/data/jinxes.json",
    "community/ccc-sleeve.png": "/resources/community/ccc-sleeve.png",
    "editions/tb.webp": "/resources/editions/tb/logo.webp",
    "roles/chef.webp": "/resources/characters/tb/chef_g.webp",
    "roles/imp.webp": "/resources/characters/tb/imp_e.webp",
    "roles/thief.webp": "/resources/characters/tb/thief.webp",
  };
  for (const [path, contents] of Object.entries(expectedFiles)) {
    expect(await readFile(join(dir, path), "utf8")).toBe(contents);
  }
});

it("does not publish new game data when artwork fails to download", async () => {
  const dir = await temporaryAssets();
  vi.stubGlobal("fetch", (url: string) => {
    if (url.endsWith("/data/roles.json"))
      return Response.json([{ id: "imp", team: "demon", edition: "tb" }]);
    if (url.endsWith("/characters/tb/imp_e.webp"))
      return new Response(null, { status: 404 });
    return new Response();
  });

  await expect(syncAssets(dir)).rejects.toThrow(
    "characters/tb/imp_e.webp: 404",
  );
  for (const file of ["roles.json", "nightsheet.json", "jinxes.json"]) {
    await expect(readFile(join(dir, "data", file))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }
});
