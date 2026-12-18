import type { StorytellerSnapshot } from "../src/lib/game-data/types";
import {
  createGameViaApi,
  expect,
  getPlayerSnapshot,
  getStorytellerSnapshot,
  joinGameViaApi,
  patchStorytellerViaApi,
  responseJson,
  test,
} from "./fixtures/multiplayer";

test("two fresh tabs joining at the same time share one seat", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const alice = await createActor();
  const created = await createGameViaApi(storyteller);
  const { joinCode, version } = created.snapshot.game;
  const tabs = [alice.page, await alice.context.newPage()] as const;

  await Promise.all(
    tabs.map(async (page) => {
      await page.goto("/");
      await page.getByRole("button", { name: /^Player/ }).click();
      await page.getByLabel("Game code").fill(joinCode);
      await page.getByLabel("Your name").fill("Alice");
      await expect(
        page.getByRole("button", { name: "Join game" }),
      ).toBeEnabled();
    }),
  );
  await Promise.all(
    tabs.map(async (page) => {
      await page.getByRole("button", { name: "Join game" }).click();
      await page.waitForURL(`**/game/${joinCode}/player/*`);
    }),
  );

  expect(tabs[0].url()).toBe(tabs[1].url());
  const snapshot = await getStorytellerSnapshot(storyteller, joinCode);
  expect(snapshot.game.version).toBe(version + 1);
  expect(snapshot.seats.filter((seat) => seat.claimedByPlayer)).toHaveLength(1);
});

test("simultaneous retries of a prepared join claim one seat", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const alice = await createActor();
  const created = await createGameViaApi(storyteller);
  const { joinCode, version } = created.snapshot.game;

  const prepare = await alice.context.request.post("/api/join", {
    data: { joinCode, playerName: "Alice" },
    maxRedirects: 0,
  });
  expect(prepare.status()).toBe(307);
  const pending = await alice.context.cookies();
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({ httpOnly: true, path: "/api/join" });

  const claim = async (playerName: string) => {
    const response = await alice.context.request.post(
      prepare.headers().location!,
      {
        data: { joinCode, playerName },
      },
    );
    expect(response.status()).toBe(200);
    return responseJson<{ seatId: string }>(response);
  };
  const [first, retry] = await Promise.all([claim("Alice"), claim(" alice ")]);
  expect(retry.seatId).toBe(first.seatId);
  expect((await claim("Alice")).seatId).toBe(first.seatId);
  const snapshot = await getStorytellerSnapshot(storyteller, joinCode);
  expect(snapshot.game.version).toBe(version + 1);
  expect(snapshot.seats.filter((seat) => seat.claimedByPlayer)).toHaveLength(1);
  const cookies = await alice.context.cookies();
  expect(cookies).toHaveLength(1);
  expect(cookies[0]).toMatchObject({ httpOnly: true, path: "/" });
});

test("a lost final-seat response can be recovered after the game fills", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const alice = await createActor();
  const created = await createGameViaApi(storyteller, { playerCount: 5 });
  const { joinCode, version } = created.snapshot.game;
  for (const name of ["Bob", "Carol", "Dave", "Eve"]) {
    await joinGameViaApi(storyteller, joinCode, name);
  }

  await alice.context.request.post("/api/join", {
    data: { joinCode, playerName: "Alice" },
    maxRedirects: 0,
  });
  const pending = await alice.context.cookies();
  const first = await joinGameViaApi(alice, joinCode, "Alice");
  // Simulate losing the response, including its Set-Cookie headers.
  await alice.context.clearCookies();
  await alice.context.addCookies(pending);

  const retry = await joinGameViaApi(alice, joinCode, "Alice");
  expect(retry.seatId).toBe(first.seatId);
  expect(retry.snapshot.game.version).toBe(version + 5);
  const { response } = await getPlayerSnapshot(alice, joinCode, first.seatId);
  expect(response.status()).toBe(200);
});

test("rejoining is idempotent per browser while a new browser claims another seat", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const alice = await createActor();
  const otherBrowser = await createActor();
  const created = await createGameViaApi(storyteller);
  const joinCode = created.snapshot.game.joinCode;

  const firstJoin = await joinGameViaApi(alice, joinCode, "Alice");
  const repeatedJoin = await joinGameViaApi(alice, joinCode, " Alice ");
  expect(repeatedJoin.seatId).toBe(firstJoin.seatId);

  const otherJoin = await joinGameViaApi(otherBrowser, joinCode, "Alice");
  expect(otherJoin.seatId).not.toBe(firstJoin.seatId);

  const snapshot = await getStorytellerSnapshot(storyteller, joinCode);
  expect(snapshot.seats.filter((seat) => seat.claimedByPlayer)).toHaveLength(2);
});

test("a removed seat does not prevent its player from joining again", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const alice = await createActor();
  const created = await createGameViaApi(storyteller, { playerCount: 6 });
  const { joinCode } = created.snapshot.game;
  const first = await joinGameViaApi(alice, joinCode, "Alice");
  const { game, seats } = await getStorytellerSnapshot(storyteller, joinCode);
  const removed = await patchStorytellerViaApi(
    storyteller,
    joinCode,
    game.version,
    {
      seats: seats.filter((seat) => seat.id !== first.seatId),
    },
  );
  expect(removed.status()).toBe(200);

  const next = await joinGameViaApi(alice, joinCode, "Alice");
  expect(next.seatId).not.toBe(first.seatId);
  expect(next.snapshot.game.version).toBe(game.version + 2);
});

test("a full game rejects another player without changing existing seats", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const created = await createGameViaApi(storyteller, { playerCount: 5 });
  const joinCode = created.snapshot.game.joinCode;
  const players = await Promise.all(
    Array.from({ length: 6 }, () => createActor()),
  );

  for (const [index, player] of players.slice(0, 5).entries()) {
    await joinGameViaApi(player, joinCode, `Player ${index + 1}`);
  }

  const rejected = await players[5]!.context.request.post("/api/join", {
    data: { joinCode, playerName: "Late Player" },
  });
  expect(rejected.status()).toBe(409);
  const body = await responseJson<{ error: { code: string } }>(rejected);
  expect(body.error.code).toBe("no_open_seats");

  const snapshot = await getStorytellerSnapshot(storyteller, joinCode);
  expect(snapshot.seats).toHaveLength(5);
  expect(snapshot.seats.every((seat) => seat.claimedByPlayer)).toBe(true);
  expect(snapshot.seats.some((seat) => seat.playerName === "Late Player")).toBe(
    false,
  );
});

test("simultaneous storyteller updates reject the stale version and preserve the winner", async ({
  createActor,
}) => {
  const storyteller = await createActor();
  const created = await createGameViaApi(storyteller);
  const joinCode = created.snapshot.game.joinCode;
  const version = created.snapshot.game.version;

  const [dayResponse, nightResponse] = await Promise.all([
    patchStorytellerViaApi(storyteller, joinCode, version, {
      phase: "day",
      dayNumber: 2,
    }),
    patchStorytellerViaApi(storyteller, joinCode, version, {
      phase: "night",
      dayNumber: 3,
    }),
  ]);
  const responses = [dayResponse, nightResponse];
  const success = responses.find((response) => response.status() === 200);
  const conflict = responses.find((response) => response.status() === 409);
  expect(success).toBeDefined();
  expect(conflict).toBeDefined();

  const successBody = await responseJson<{ snapshot: StorytellerSnapshot }>(
    success!,
  );
  const conflictBody = await responseJson<{ error: { code: string } }>(
    conflict!,
  );
  expect(conflictBody.error.code).toBe("conflict");

  const finalSnapshot = await getStorytellerSnapshot(storyteller, joinCode);
  expect(finalSnapshot.game.version).toBe(version + 1);
  expect(finalSnapshot.game.phase).toBe(successBody.snapshot.game.phase);
  expect(finalSnapshot.game.dayNumber).toBe(
    successBody.snapshot.game.dayNumber,
  );
});
