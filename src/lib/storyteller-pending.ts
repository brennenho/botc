import type { Game } from "@/lib/game-data/types";
import {
  editSchema,
  type StorytellerEdit,
} from "@/lib/game-state/storyteller-edits";

const prefix = "botc:pending:v1:";
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export type PendingEdit = {
  key: string;
  edit: StorytellerEdit;
  persisted: boolean;
};

function parseEdit(value: string) {
  try {
    return editSchema.parse(JSON.parse(value));
  } catch {
    // A damaged entry must not prevent recovery of later edits.
    return null;
  }
}

// One key per edit keeps an acknowledgement in one tab from clearing a
// different tab's work. The creation time disambiguates reused join codes.
export function pendingEdits(game: Pick<Game, "joinCode" | "createdAt">) {
  const gameKey = prefix + game.joinCode + ":" + game.createdAt + ":";
  // Keep clicks ordered even when the clock repeats a millisecond.
  let lastTime = 0;
  function restore(): PendingEdit[] {
    const pending: PendingEdit[] = [];
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue;
        const time = Number(key.split(":").at(-2));
        if (!Number.isFinite(time) || time < Date.now() - RETENTION_MS) {
          localStorage.removeItem(key);
          continue;
        }
        if (!key.startsWith(gameKey)) continue;
        const value = localStorage.getItem(key);
        if (!value) continue;
        const edit = parseEdit(value);
        if (!edit) {
          localStorage.removeItem(key);
          continue;
        }
        pending.push({ key, edit, persisted: true });
        lastTime = Math.max(time, lastTime);
      }
    } catch {
      // Storage may be disabled. New edits still work in memory.
    }
    return pending.sort((a, b) => a.key.localeCompare(b.key));
  }

  function append(edit: StorytellerEdit): PendingEdit {
    lastTime = Math.max(Date.now(), lastTime + 1);
    const key = gameKey + lastTime + ":" + crypto.randomUUID();
    try {
      localStorage.setItem(key, JSON.stringify(edit));
      return { key, edit, persisted: true };
    } catch {
      return { key, edit, persisted: false };
    }
  }

  function acknowledged({ key, persisted }: PendingEdit) {
    try {
      return persisted && localStorage.getItem(key) === null;
    } catch {
      return false;
    }
  }

  function remove({ key, persisted }: PendingEdit) {
    try {
      if (persisted) localStorage.removeItem(key);
    } catch {
      // The server has already accepted the change.
    }
  }

  return { restore, append, acknowledged, remove };
}
