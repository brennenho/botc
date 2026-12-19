import type { RESIDENT_TEAMS, TEAM_ORDER } from "./constants";
import type { NightReminderAction } from "@/lib/game-data/night-reminder-actions";

export type EditionId = "tb" | "bmr" | "snv";
export type CustomScript = {
  name: string;
  author?: string;
  roleIds: string[];
  firstNight?: string[];
  otherNight?: string[];
  bootlegger?: string[];
};
export type GameScript = EditionId | CustomScript;
export type ResidentTeam = (typeof RESIDENT_TEAMS)[number];
export type Team = (typeof TEAM_ORDER)[number];
export type Alignment = "good" | "evil";
export type Phase = "setup" | "day" | "night";

export type GamePhase = { phase: Phase; dayNumber: number };

type AssignmentChange = {
  seatId: string;
  playerName: string;
  fromRoleId: string | null;
  toRoleId: string | null;
};

export type CharacterAssignments = [AssignmentChange, ...AssignmentChange[]];

export type GameEvent = GamePhase & {
  gameVersion: number;
  ordinal: number;
  occurredAt: string;
} & (
    | { kind: "phase_started" }
    | {
        kind: "alignment_changed";
        alignmentChange: {
          seatId: string;
          playerName: string;
          from: Alignment;
          to: Alignment;
        };
      }
    | {
        kind: "character_assignments_changed";
        assignments: CharacterAssignments;
      }
    | {
        kind: "player_status_changed";
        playerStatus: { seatId: string; playerName: string; alive: boolean };
      }
    | {
        kind: "reminder_placed" | "reminder_removed";
        reminder: {
          label: string;
          roleId: string | null;
          playerName: string | null;
        };
      }
  );

export type Role = {
  id: string;
  name: string;
  edition: string;
  team: Team;
  ability: string;
  flavor?: string;
  firstNightReminder?: string;
  otherNightReminder?: string;
  reminders: string[];
  setup: boolean;
  imagePath: string;
};

export type TeamCounts = Record<ResidentTeam, number>;

export type SetupAssessment = {
  legal: boolean;
  assignedCount: number;
  expected: TeamCounts | null;
  actual: TeamCounts;
  warnings: string[];
};

export type SetupReminderWarning = {
  roleId: string;
  roleName: string;
  missing: { label: string; count: number }[];
};

export type NightOrderEntry = {
  id: string;
  name: string;
  reminder: string;
  reminderActions: NightReminderAction[];
  role: Role | null;
  system: boolean;
};

export type Game = {
  joinCode: string;
  edition: GameScript;
  phase: Phase;
  dayNumber: number;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type Seat = {
  id: string;
  seatIndex: number;
  playerName: string;
  claimedByPlayer: boolean;
  roleId: string | null;
  alignment: Alignment;
  alive: boolean;
  ghostVoteAvailable: boolean;
  isTraveller: boolean;
  joinedAt: string;
};

export type PlayerSeatView = {
  id: string;
  seatIndex: number;
  playerName: string | null;
  occupied: boolean;
  publicRoleId: string | null;
  alive: boolean;
  ghostVoteAvailable: boolean;
  isTraveller: boolean;
  position: {
    x: number;
    y: number;
  };
};

export type GameToken = {
  id: string;
  seatId: string | null;
  tokenType: "reminder" | "bluff" | "custom";
  roleId: string | null;
  label: string;
  position: number;
  metadata: Record<string, unknown>;
};

export type StorytellerSnapshot = {
  game: Game;
  events: GameEvent[];
  seats: Seat[];
  gameTokens: GameToken[];
};

export type StorytellerPatch = {
  setAlignment?: { seatId: string; alignment: Alignment };
  phase?: Phase;
  dayNumber?: number;
  seats?: Seat[];
  gameTokens?: GameToken[];
};

export type VersionedStorytellerPatch = StorytellerPatch & {
  expectedVersion: number;
};

export type PlayerSnapshot = {
  game: Pick<Game, "joinCode" | "edition" | "phase" | "dayNumber" | "version">;
  seat: Seat;
  seats: PlayerSeatView[];
};
