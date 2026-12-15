import { z } from "zod";
import { roleById } from "@/lib/game-data";

const roleId = z
  .string()
  .trim()
  .refine((value) => roleById.has(value), "Character is not supported.");

export const mutableSeat = z
  .object({
    id: z.string().uuid(),
    seatIndex: z.number().int().min(0).max(19),
    playerName: z.string().trim().min(1).max(40),
    claimedByPlayer: z.boolean(),
    roleId: roleId.nullable(),
    alignment: z.enum(["good", "evil"]),
    alive: z.boolean(),
    ghostVoteAvailable: z.boolean(),
    isTraveller: z.boolean(),
    joinedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const mutableToken = z
  .object({
    id: z.string().uuid(),
    seatId: z.string().uuid().nullable(),
    tokenType: z.enum(["reminder", "bluff", "custom"]),
    roleId: roleId.nullable(),
    label: z.string().trim().min(1).max(80),
    position: z.number().int().min(0),
    metadata: z.record(z.string(), z.unknown()),
  })
  .strict();
