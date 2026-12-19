import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

import { GAME_CODE_ALPHABET, GAME_CODE_LENGTH } from "@/lib/game-code";

export function createSecretToken(prefix: "st" | "pl") {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function tokenMatchesHash(token: string, expectedHash: string) {
  const actual = Buffer.from(hashToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function createJoinCode() {
  let code = "";

  for (let index = 0; index < GAME_CODE_LENGTH; index += 1) {
    code += GAME_CODE_ALPHABET[randomInt(GAME_CODE_ALPHABET.length)];
  }

  return code;
}
