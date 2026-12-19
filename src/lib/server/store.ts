import { normalizeGameCode } from "@/lib/game-code";
import { isTravellerRole, roleById } from "@/lib/game-data";
import {
  ASSIGNABLE_TEAMS,
  DEFAULT_PLAYER_COUNT,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_STARTING_PLAYERS,
} from "@/lib/game-data/constants";
import type {
  Alignment,
  EditionId,
  CustomScript,
  GameScript,
  GameEvent,
  GameToken,
  Phase,
  PlayerSnapshot,
  Seat,
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import { reconcileDemonBluffs } from "@/lib/game-state/demon-bluffs";
import {
  normalizeReminderOrders,
  reconcilePlayerPositions,
} from "@/lib/game-state/normalization";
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
  seat_id: string | null;
  token_type: GameToken["tokenType"];
  role_id: string | null;
  label: string;
  position: number;
  metadata: Record<string, unknown>;
};

type SnapshotRow = GameRow & {
  seats: SeatRow[];
  game_tokens: TokenRow[];
  game_events?: GameEvent[];
};

type CreatedGame = {
  credential: string;
  snapshot: StorytellerSnapshot;
};

type JoinedGame = {
  credential: string;
  seatId: string;
  snapshot: PlayerSnapshot;
};

const gameColumns =
  "join_code, edition, custom_script, phase, day_number, version, storyteller_token_hash, created_at, updated_at";
const seatColumns =
  "id, seat_index, player_name, player_token_hash, role_id, alignment, alive, ghost_vote_available, joined_at";
const tokenColumns =
  "id, seat_id, token_type, role_id, label, position, metadata";
const snapshotColumns = `${gameColumns}, seats(${seatColumns}), game_tokens(${tokenColumns})`;
const eventColumns =
  "kind, reminder, playerStatus:player_status, assignments, alignmentChange:alignment_change, phase, dayNumber:day_number, gameVersion:game_version, ordinal, occurredAt:occurred_at";

function gameScript(row: GameRow): GameScript {
  return row.edition === "custom" ? row.custom_script! : row.edition;
}

function publicGame(row: GameRow): PlayerSnapshot["game"] {
  return {
    joinCode: row.join_code,
    edition: gameScript(row),
    phase: row.phase,
    dayNumber: row.day_number,
    version: row.version,
  };
}

function toSeat(row: SeatRow): Seat {
  return {
    id: row.id,
    seatIndex: row.seat_index,
    playerName: row.player_name,
    claimedByPlayer: Boolean(row.player_token_hash),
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

function normalizeGameTokens(tokens: GameToken[]) {
  const reconciled = reconcilePlayerPositions(tokens);
  return normalizeReminderOrders(reconcileReminderInventory(reconciled));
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
    if (!role) return false;
    if (assignable && !ASSIGNABLE_TEAMS.some((team) => team === role.team))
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

async function requireGameByCode(gameCode: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("games")
    .select(gameColumns)
    .eq("join_code", normalizeGameCode(gameCode))
    .maybeSingle<GameRow>();

  if (error) throw databaseError(error);
  if (!data) throw new GameStoreError("not_found", "Game not found.");
  return data;
}

async function loadSnapshot(gameCode: string, view: "storyteller" | "player") {
  // Embed the related rows so one SQL statement reads the entire board at
  // the same version, even if another move commits during the request.
  const columns =
    view === "storyteller"
      ? `${snapshotColumns}, game_events(${eventColumns})`
      : snapshotColumns;
  let query = getSupabaseAdmin()
    .from("games")
    .select(columns)
    .eq("join_code", normalizeGameCode(gameCode))
    .order("seat_index", { referencedTable: "seats" })
    .order("position", { referencedTable: "game_tokens" });

  if (view === "storyteller") {
    query = query
      .order("game_version", {
        referencedTable: "game_events",
        ascending: false,
      })
      .order("ordinal", { referencedTable: "game_events", ascending: false });
  } else {
    query = query.eq("game_tokens.token_type", "custom");
  }

  const { data, error } = await query.maybeSingle<SnapshotRow>();
  if (error) throw databaseError(error);
  if (!data) throw new GameStoreError("not_found", "Game not found.");
  return data;
}

export async function createGame(
  edition: GameScript,
  playerCount = DEFAULT_PLAYER_COUNT,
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
  credential: string,
): Promise<JoinedGame> {
  const normalizedCode = normalizeGameCode(joinCode);
  const normalizedName = playerName.trim();
  if (!normalizedName || normalizedName.length > MAX_PLAYER_NAME_LENGTH) {
    throw new GameStoreError(
      "invalid_input",
      `Player name must be between 1 and ${MAX_PLAYER_NAME_LENGTH} characters.`,
    );
  }

  const { data, error } = (await getSupabaseAdmin().rpc("botc_join_game", {
    p_join_code: normalizedCode,
    p_player_name: normalizedName,
    p_player_token_hash: hashToken(credential),
  })) as RpcResult;

  if (error) throw databaseError(error, "Unable to join game.");
  const result = (
    data as Array<{
      game_id: string;
      game_version: number | null;
      seat_id: string;
    }> | null
  )?.[0];
  if (!result) {
    throw new GameStoreError("unavailable", "Unable to join game.", {
      needsDeveloperAttention: true,
    });
  }

  if (result.game_version !== null) {
    await broadcastGameInvalidation(normalizedCode, result.game_version);
  }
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
  const row = await loadSnapshot(gameCode, "storyteller");
  assertCredential(row.storyteller_token_hash, credential, "Storyteller");

  const gameTokens = reconcileDemonBluffs(row.game_tokens.map(toToken));
  return {
    game: {
      ...publicGame(row),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    events: row.game_events ?? [],
    seats: row.seats.map(toSeat),
    gameTokens: normalizeGameTokens(gameTokens),
  };
}

export async function getPlayerSnapshotByCode(
  gameCode: string,
  seatId: string,
  credential: string,
): Promise<PlayerSnapshot> {
  const row = await loadSnapshot(gameCode, "player");
  const seat = row.seats.find((candidate) => candidate.id === seatId);
  if (!seat) throw new GameStoreError("not_found", "Game or seat not found.");
  assertCredential(seat.player_token_hash, credential, "Player");

  return {
    game: publicGame(row),
    seat: toSeat(seat),
    seats: createPlayerSeatViews(
      row.seats.map(toSeat),
      reconcilePlayerPositions(row.game_tokens.map(toToken)),
    ),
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
  assertCredential(
    storedGame.storyteller_token_hash,
    credential,
    "Storyteller",
  );
  assertSupportedRoleIds(gameScript(storedGame), patch.seats, patch.gameTokens);
  const seats = patch.seats ? normalizeUpdatedSeats(patch.seats) : undefined;
  const gameTokens = patch.gameTokens && normalizeGameTokens(patch.gameTokens);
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
