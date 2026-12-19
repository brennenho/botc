// Match the database limits on total seats, including Travellers.
export const MIN_STARTING_PLAYERS = 5;
export const MAX_PLAYERS = 20;

export const DEFAULT_PLAYER_COUNT = 7;
export const MAX_PLAYER_NAME_LENGTH = 40;

export const RESIDENT_TEAMS = [
  "townsfolk",
  "outsider",
  "minion",
  "demon",
] as const;
export const ASSIGNABLE_TEAMS = [...RESIDENT_TEAMS, "traveller"] as const;
export const TEAM_ORDER = [...ASSIGNABLE_TEAMS, "fabled", "loric"] as const;
