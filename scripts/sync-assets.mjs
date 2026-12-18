import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const baseUrl = "https://release.botc.app/resources";
const logoEditions = ["tb", "bmr", "snv", "taf", "custom"];

/** @param {string} path */
async function download(path) {
  const response = await fetch(`${baseUrl}/${path}`);
  if (!response.ok) {
    throw new Error(`Failed to download ${path}: ${response.status}`);
  }

  return Buffer.from(await response.arrayBuffer());
}

/** @param {string} assetDir */
export async function syncAssets(assetDir) {
  /**
   * @param {string} path
   * @param {Buffer} bytes
   */
  async function save(path, bytes) {
    const fullPath = join(assetDir, path);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, bytes);
  }

  const roleData = await download("data/roles.json");
  const roles = JSON.parse(roleData.toString("utf8"));
  const nightsheet = await download("data/nightsheet.json");
  const jinxes = await download("data/jinxes.json");

  for (const path of [
    "community/ccc-parchment.png",
    "community/ccc-sleeve.png",
  ]) {
    await save(path, await download(path));
  }

  for (const edition of logoEditions) {
    await save(
      `editions/${edition}.webp`,
      await download(`editions/${edition}/logo.webp`),
    );
  }

  for (const { id, team, edition } of roles) {
    const suffix =
      team === "townsfolk" || team === "outsider"
        ? "_g"
        : team === "minion" || team === "demon"
          ? "_e"
          : "";
    const artwork = await download(`characters/${edition}/${id}${suffix}.webp`);
    await save(`roles/${id}.webp`, artwork);
  }

  // Keep the previous game data if any artwork download fails.
  await save("data/roles.json", roleData);
  await save("data/nightsheet.json", nightsheet);
  await save("data/jinxes.json", jinxes);
}

if (import.meta.main) {
  await syncAssets(join(import.meta.dirname, "../public/assets"));
  console.log("BOTC resources synced.");
}
