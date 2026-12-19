export const GAME_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const GAME_CODE_LENGTH = 6;
export const GAME_CODE_PATTERN = new RegExp(
  `^[${GAME_CODE_ALPHABET}]{${GAME_CODE_LENGTH}}$`,
);
const invalidCodeCharacters = new RegExp(`[^${GAME_CODE_ALPHABET}]`, "g");

export function normalizeGameCode(gameCode: string) {
  return gameCode.trim().toUpperCase();
}

export function formatGameCodeInput(value: string) {
  return normalizeGameCode(value)
    .replace(invalidCodeCharacters, "")
    .slice(0, GAME_CODE_LENGTH);
}

export function isValidGameCode(gameCode: string) {
  return GAME_CODE_PATTERN.test(normalizeGameCode(gameCode));
}
