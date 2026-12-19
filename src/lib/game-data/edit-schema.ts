import { z } from "zod";

import { roleById } from "@/lib/game-data";
import { MAX_PLAYER_NAME_LENGTH, MAX_PLAYERS } from "@/lib/game-data/constants";

export const playerNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PLAYER_NAME_LENGTH);

const roleId = z
  .string()
  .trim()
  .refine((value) => roleById.has(value), "Character is not supported.");

export const mutableSeat = z.strictObject({
  id: z.string().uuid(),
  seatIndex: z
    .number()
    .int()
    .min(0)
    .max(MAX_PLAYERS - 1),
  playerName: playerNameSchema,
  claimedByPlayer: z.boolean(),
  roleId: roleId.nullable(),
  alignment: z.enum(["good", "evil"]),
  alive: z.boolean(),
  ghostVoteAvailable: z.boolean(),
  isTraveller: z.boolean(),
  joinedAt: z.string().datetime({ offset: true }),
});

export const mutableToken = z.strictObject({
  id: z.string().uuid(),
  seatId: z.string().uuid().nullable(),
  tokenType: z.enum(["reminder", "bluff", "custom"]),
  roleId: roleId.nullable(),
  label: z.string().trim().min(1).max(80),
  position: z.number().int().min(0),
  metadata: z.record(z.string(), z.unknown()),
});

export const gameEditFields = {
  phase: z.enum(["setup", "day", "night"]).optional(),
  dayNumber: z.number().int().positive().optional(),
  setAlignment: z
    .strictObject({
      seatId: z.string().uuid(),
      alignment: z.enum(["good", "evil"]),
    })
    .optional(),
};
