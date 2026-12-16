import type { Game } from "@/lib/game-data/types";
import {
  editSchema,
  type StorytellerEdit,
} from "@/lib/game-state/storyteller-edits";

const PREFIX = "botc:pending:v1:";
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
    return null;
  }
}

export function pendingEdits(game: Pick<Game, "joinCode" | "createdAt">) {
  const gameKey = `${PREFIX}${game.joinCode}:${game.createdAt}:`;
  let lastTime = 0;

  function restore(): PendingEdit[] {
    const pending: PendingEdit[] = [];
    const cutoff = Date.now() - RETENTION_MS;
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(PREFIX)) continue;
        const time = Number(key.split(":").at(-2));
        if (!Number.isFinite(time) || time < cutoff) {
          localStorage.removeItem(key);
          continue;
        }
        if (!key.startsWith(gameKey)) continue;
        const value = localStorage.getItem(key);
        if (value === null) continue;
        const edit = parseEdit(value);
        if (!edit) {
          localStorage.removeItem(key);
          continue;
        }
        pending.push({ key, edit, persisted: true });
        lastTime = Math.max(time, lastTime);
      }
    } catch {
      // Some browsers block access to localStorage.
    }
    return pending.sort((a, b) => a.key.localeCompare(b.key));
  }

  function append(edit: StorytellerEdit): PendingEdit {
    lastTime = Math.max(Date.now(), lastTime + 1);
    const key = `${gameKey}${lastTime}:${crypto.randomUUID()}`;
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
      // Storage access can change after an edit is saved.
    }
  }

  return { restore, append, acknowledged, remove };
}
