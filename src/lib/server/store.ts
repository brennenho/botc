import { normalizeGameCode } from "@/lib/game-code";
import { isTravellerRole, roleById } from "@/lib/game-data";
import { MAX_PLAYERS, MIN_STARTING_PLAYERS } from "@/lib/game-data/constants";
import type {
  Alignment,
  EditionId,
  CustomScript,
  GameScript,
  Game,
  GameEvent,
  GameToken,
  Phase,
  PlayerSnapshot,
  Seat,
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import { normalizeReminderOrders } from "@/lib/game-state/normalization";
import { createPlayerSeatViews } from "@/lib/player-seat-view";
import { reconcileReminderInventory } from "@/lib/reminders";
import { databaseError, GameStoreError } from "@/lib/server/errors";
import { broadcastGameInvalidation } from "@/lib/server/game-invalidation";
import { normalizeUpdatedSeats } from "@/lib/server/seat-normalization";
import {
  createJoinCode,
  createSecretToken,
  hashToken,
  tokenMatchesHash,
} from "@/lib/server/tokens";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

type RpcError = {
  code?: string;
  message?: string;
};

type RpcResult = {
  data: unknown;
  error: RpcError | null;
};

type GameRow = {
  id: string;
  join_code: string;
  edition: EditionId | "custom";
  custom_script: CustomScript | null;
  phase: Phase;
  day_number: number;
  version: number;
  storyteller_token_hash: string;
  created_at: string;
  updated_at: string;
};

type SeatRow = {
  id: string;
  game_id: string;
  seat_index: number;
  player_name: string;
  player_token_hash: string | null;
  role_id: string | null;
  alignment: Alignment;
  alive: boolean;
  ghost_vote_available: boolean;
  joined_at: string;
};

type TokenRow = {
  id: string;
  game_id: string;
  seat_id: string | null;
  token_type: GameToken["tokenType"];
  role_id: string | null;
  label: string;
  position: number;
  metadata: Record<string, unknown>;
};

type StoredGame = Game & {
  id: string;
  storytellerTokenHash: string;
};

type StoredSeat = Seat & {
  gameId: string;
  playerTokenHash: string | null;
};

export type CreatedGame = {
  credential: string;
  snapshot: StorytellerSnapshot;
};

export type JoinedGame = {
  credential: string;
  seatId: string;
  snapshot: PlayerSnapshot;
};

const gameColumns =
  "id, join_code, edition, custom_script, phase, day_number, version, storyteller_token_hash, created_at, updated_at";
const seatColumns =
  "id, game_id, seat_index, player_name, player_token_hash, role_id, alignment, alive, ghost_vote_available, joined_at";
const tokenColumns =
  "id, game_id, seat_id, token_type, role_id, label, position, metadata";

function toStoredGame(row: GameRow): StoredGame {
  return {
    id: row.id,
    joinCode: row.join_code,
    edition: row.edition === "custom" ? row.custom_script! : row.edition,
    phase: row.phase,
    dayNumber: row.day_number,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    storytellerTokenHash: row.storyteller_token_hash,
  };
}

function toStoredSeat(row: SeatRow): StoredSeat {
  return {
    id: row.id,
    gameId: row.game_id,
    seatIndex: row.seat_index,
    playerName: row.player_name,
    claimedByPlayer: Boolean(row.player_token_hash),
    playerTokenHash: row.player_token_hash,
    roleId: row.role_id,
    alignment: row.alignment,
    alive: row.alive,
    ghostVoteAvailable: row.ghost_vote_available,
    isTraveller: isTravellerRole(row.role_id),
    joinedAt: row.joined_at,
  };
}

function toToken(row: TokenRow): GameToken {
  return {
    id: row.id,
    seatId: row.seat_id,
    tokenType: row.token_type,
    roleId: row.role_id,
    label: row.label,
    position: row.position,
    metadata: row.metadata ?? {},
  };
}

function publicGame(game: StoredGame): Game {
  return {
    joinCode: game.joinCode,
    edition: game.edition,
    phase: game.phase,
    dayNumber: game.dayNumber,
    version: game.version,
    createdAt: game.createdAt,
    updatedAt: game.updatedAt,
  };
}

function playerGame(game: StoredGame): PlayerSnapshot["game"] {
  return {
    joinCode: game.joinCode,
    edition: game.edition,
    phase: game.phase,
    dayNumber: game.dayNumber,
    version: game.version,
  };
}

function publicSeat(seat: StoredSeat): Seat {
  return {
    id: seat.id,
    seatIndex: seat.seatIndex,
    playerName: seat.playerName,
    claimedByPlayer: seat.claimedByPlayer,
    roleId: seat.roleId,
    alignment: seat.alignment,
    alive: seat.alive,
    ghostVoteAvailable: seat.ghostVoteAvailable,
    isTraveller: seat.isTraveller,
    joinedAt: seat.joinedAt,
  };
}

function assertCredential(
  tokenHash: string | null,
  credential: string,
  kind: "Player" | "Storyteller",
) {
  if (!credential || !tokenHash || !tokenMatchesHash(credential, tokenHash)) {
    throw new GameStoreError("unauthorized", `${kind} credential is invalid.`);
  }
}

function assertSupportedRoleIds(
  script: GameScript,
  seats: Seat[] | undefined,
  tokens: GameToken[] | undefined,
) {
  function allowed(id: string, assignable: boolean) {
    const role = roleById.get(id);
    if (
      !role ||
      (assignable && (role.team === "fabled" || role.team === "loric"))
    )
      return false;
    if (typeof script === "string")
      return ["tb", "bmr", "snv"].includes(role.edition);
    return script.roleIds.includes(id) || role.team === "traveller";
  }
  if (
    seats?.some((seat) => seat.roleId && !allowed(seat.roleId, true)) ||
    tokens?.some(
      (token) =>
        token.roleId && !allowed(token.roleId, token.tokenType === "bluff"),
    )
  ) {
    throw new GameStoreError(
      "invalid_input",
      "The update contains a character unavailable for this game.",
    );
  }
}

async function findGameByCode(gameCode: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("games")
    .select(gameColumns)
    .eq("join_code", normalizeGameCode(gameCode))
    .maybeSingle<GameRow>();

  if (error) throw databaseError(error);
  return data ? toStoredGame(data) : null;
}

async function requireGameByCode(gameCode: string) {
  const game = await findGameByCode(gameCode);
  if (!game) throw new GameStoreError("not_found", "Game not found.");
  return game;
}

async function loadSeats(gameId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("seats")
    .select(seatColumns)
    .eq("game_id", gameId)
    .order("seat_index", { ascending: true })
    .returns<SeatRow[]>();

  if (error) throw databaseError(error);
  return (data ?? []).map(toStoredSeat);
}

async function loadTokens(gameId: string, tokenType?: GameToken["tokenType"]) {
  let query = getSupabaseAdmin()
    .from("game_tokens")
    .select(tokenColumns)
    .eq("game_id", gameId)
    .order("position", { ascending: true });

  if (tokenType) query = query.eq("token_type", tokenType);

  const { data, error } = await query.returns<TokenRow[]>();
  if (error) throw databaseError(error);
  return (data ?? []).map(toToken);
}

export async function gameExistsByCode(gameCode: string) {
  return (await findGameByCode(gameCode)) !== null;
}

export async function createGame(
  edition: GameScript,
  playerCount = 7,
): Promise<CreatedGame> {
  if (
    !Number.isInteger(playerCount) ||
    playerCount < MIN_STARTING_PLAYERS ||
    playerCount > MAX_PLAYERS
  ) {
    throw new GameStoreError(
      "invalid_input",
      `Player count must be between ${MIN_STARTING_PLAYERS} and ${MAX_PLAYERS}.`,
    );
  }

  const supabase = getSupabaseAdmin();
  const credential = createSecretToken("st");

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const joinCode = createJoinCode();
    const { data, error } = (await supabase.rpc("botc_create_game", {
      p_edition: typeof edition === "string" ? edition : "custom",
      ...(typeof edition === "object" && { p_custom_script: edition }),
      p_game_id: crypto.randomUUID(),
      p_join_code: joinCode,
      p_player_count: playerCount,
      p_storyteller_token_hash: hashToken(credential),
    })) as RpcResult;

    if (!error) {
      const result = (
        data as Array<{ game_id: string; game_version: number }> | null
      )?.[0];
      if (!result) {
        throw new GameStoreError("unavailable", "Unable to create game.", {
          needsDeveloperAttention: true,
        });
      }

      await broadcastGameInvalidation(joinCode, result.game_version);
      return {
        credential,
        snapshot: await getStorytellerSnapshotByCode(joinCode, credential),
      };
    }

    if (error.code !== "23505") {
      throw databaseError(error, "Unable to create game.");
    }
  }

  throw new GameStoreError(
    "unavailable",
    "Unable to reserve a unique game code. Please try again.",
  );
}

export async function joinGame(
  joinCode: string,
  playerName: string,
): Promise<JoinedGame> {
  const normalizedCode = normalizeGameCode(joinCode);
  const normalizedName = playerName.trim();
  if (!normalizedName || normalizedName.length > 40) {
    throw new GameStoreError(
      "invalid_input",
      "Player name must be between 1 and 40 characters.",
    );
  }

  const credential = createSecretToken("pl");
  const { data, error } = (await getSupabaseAdmin().rpc("botc_join_game", {
    p_join_code: normalizedCode,
    p_player_name: normalizedName,
    p_player_token_hash: hashToken(credential),
  })) as RpcResult;

  if (error) throw databaseError(error, "Unable to join game.");
  const result = (
    data as Array<{
      game_id: string;
      game_version: number;
      seat_id: string;
    }> | null
  )?.[0];
  if (!result) {
    throw new GameStoreError("unavailable", "Unable to join game.", {
      needsDeveloperAttention: true,
    });
  }

  await broadcastGameInvalidation(normalizedCode, result.game_version);
  return {
    credential,
    seatId: result.seat_id,
    snapshot: await getPlayerSnapshotByCode(
      normalizedCode,
      result.seat_id,
      credential,
    ),
  };
}

export async function getStorytellerSnapshotByCode(
  gameCode: string,
  credential: string,
): Promise<StorytellerSnapshot> {
  const game = await requireGameByCode(gameCode);
  assertCredential(game.storytellerTokenHash, credential, "Storyteller");
  const [seats, gameTokens, events] = await Promise.all([
    loadSeats(game.id),
    loadTokens(game.id),
    getSupabaseAdmin()
      .from("game_events")
      .select(
        "kind, reminder, playerStatus:player_status, assignments, alignmentChange:alignment_change, phase, dayNumber:day_number, gameVersion:game_version, ordinal, occurredAt:occurred_at",
      )
      .eq("game_id", game.id)
      .lte("game_version", game.version)
      .order("game_version", { ascending: false })
      .order("ordinal", { ascending: false })
      .returns<GameEvent[]>(),
  ]);
  if (events.error) throw databaseError(events.error);

  return {
    game: publicGame(game),
    events: events.data ?? [],
    seats: seats.map(publicSeat),
    gameTokens: normalizeReminderOrders(reconcileReminderInventory(gameTokens)),
  };
}

export async function getPlayerSnapshotByCode(
  gameCode: string,
  seatId: string,
  credential: string,
): Promise<PlayerSnapshot> {
  const game = await requireGameByCode(gameCode);
  const seats = await loadSeats(game.id);
  const seat = seats.find((candidate) => candidate.id === seatId);
  if (!seat) throw new GameStoreError("not_found", "Game or seat not found.");
  assertCredential(seat.playerTokenHash, credential, "Player");

  const positionTokens = await loadTokens(game.id, "custom");
  return {
    game: playerGame(game),
    seat: publicSeat(seat),
    seats: createPlayerSeatViews(seats.map(publicSeat), positionTokens),
  };
}

export async function updateStorytellerGameByCode(
  gameCode: string,
  credential: string,
  expectedVersion: number,
  patch: StorytellerPatch,
) {
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new GameStoreError("invalid_input", "Game version is invalid.");
  }

  const storedGame = await requireGameByCode(gameCode);
  assertCredential(storedGame.storytellerTokenHash, credential, "Storyteller");
  assertSupportedRoleIds(storedGame.edition, patch.seats, patch.gameTokens);
  const seats = patch.seats ? normalizeUpdatedSeats(patch.seats) : undefined;
  const gameTokens = patch.gameTokens
    ? normalizeReminderOrders(reconcileReminderInventory(patch.gameTokens))
    : undefined;
  const seatPayload = seats?.map((seat) => ({
    id: seat.id,
    seatIndex: seat.seatIndex,
    playerName: seat.playerName,
    roleId: seat.roleId,
    alignment: seat.alignment,
    alive: seat.alive,
    ghostVoteAvailable: seat.ghostVoteAvailable,
    isTraveller: seat.isTraveller,
  }));
  const tokenPayload = gameTokens?.map((token) => ({
    id: token.id,
    seatId: token.seatId,
    tokenType: token.tokenType,
    roleId: token.roleId,
    label: token.label.trim(),
    position: token.position,
    metadata: token.metadata,
  }));
  const normalizedCode = normalizeGameCode(gameCode);
  const gameParams = {
    p_expected_version: expectedVersion,
    p_join_code: normalizedCode,
    p_storyteller_token_hash: hashToken(credential),
  };
  const db = getSupabaseAdmin();
  const { data, error } = (
    patch.setAlignment
      ? await db.rpc("botc_set_alignment", {
          ...gameParams,
          p_seat_id: patch.setAlignment.seatId,
          p_alignment: patch.setAlignment.alignment,
        })
      : await db.rpc("botc_update_game", {
          ...gameParams,
          p_day_number: patch.dayNumber ?? null,
          p_game_tokens: tokenPayload ?? null,
          p_phase: patch.phase ?? null,
          p_seats: seatPayload ?? null,
        })
  ) as RpcResult;

  if (error) throw databaseError(error, "Unable to update game.");
  const result = (
    data as Array<{ game_id: string; game_version: number }> | null
  )?.[0];
  if (!result) {
    throw new GameStoreError("unavailable", "Unable to update game.", {
      needsDeveloperAttention: true,
    });
  }

  await broadcastGameInvalidation(normalizedCode, result.game_version);
  return getStorytellerSnapshotByCode(normalizedCode, credential);
}
