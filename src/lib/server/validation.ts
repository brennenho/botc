import { z } from "zod";

import {
  gameEditFields,
  mutableSeat,
  mutableToken,
} from "@/lib/game-data/edit-schema";
import { customScriptSchema } from "@/lib/game-data/custom-script";
import { MAX_PLAYERS, MIN_STARTING_PLAYERS } from "@/lib/game-data/constants";
import { GAME_CODE_PATTERN } from "@/lib/game-code";
import { reconcileDemonBluffs } from "@/lib/game-state/demon-bluffs";
import { GameStoreError } from "@/lib/server/errors";

export function parseJsonBody(
  text: string,
  message = "Request body must be valid JSON.",
): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new GameStoreError("invalid_input", message);
  }
}

const gameCode = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(GAME_CODE_PATTERN, "Enter a valid game code."));

export const createGameSchema = z
  .object({
    edition: z.union([z.enum(["tb", "bmr", "snv"]), customScriptSchema]),
    playerCount: z
      .number()
      .int()
      .min(MIN_STARTING_PLAYERS)
      .max(MAX_PLAYERS)
      .default(7),
  })
  .strict();

export const joinGameSchema = z
  .object({
    joinCode: gameCode,
    playerName: z.string().trim().min(1).max(40),
  })
  .strict();

export const storytellerPatchSchema = z
  .strictObject({
    code: gameCode,
    expectedVersion: z.number().int().positive(),
    ...gameEditFields,
    seats: z.array(mutableSeat).max(MAX_PLAYERS).optional(),
    gameTokens: z
      .array(mutableToken)
      .max(250)
      .refine(
        (tokens) => reconcileDemonBluffs(tokens).length === tokens.length,
        "Demon bluffs must have distinct characters in separate valid slots.",
      )
      .optional(),
  })
  .refine(
    ({ code: _code, expectedVersion: _version, ...patch }) =>
      Object.values(patch).some((value) => value !== undefined),
    "Include at least one game update.",
  )
  .refine(
    ({ setAlignment, phase, dayNumber, seats, gameTokens }) =>
      !setAlignment ||
      [phase, dayNumber, seats, gameTokens].every(
        (value) => value === undefined,
      ),
    "Save manual alignment changes separately from other game updates.",
  );

export const gameCodeSchema = gameCode;
export const seatIdSchema = z.string().uuid();

export type MutableSeatInput = z.infer<typeof mutableSeat>;
export type MutableTokenInput = z.infer<typeof mutableToken>;
