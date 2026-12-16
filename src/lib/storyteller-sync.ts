import { fetchStorytellerGame, updateStorytellerGame } from "@/lib/api";
import { AppError, isTerminalGameError, toAppError } from "@/lib/app-error";
import type {
  StorytellerPatch,
  StorytellerSnapshot,
} from "@/lib/game-data/types";
import {
  applyEdit,
  createEdit,
  patchForEdit,
} from "@/lib/game-state/storyteller-edits";
import { pendingEdits, type PendingEdit } from "@/lib/storyteller-pending";

export type StorytellerUpdate =
  StorytellerPatch | ((snapshot: StorytellerSnapshot) => StorytellerPatch);
export type StorytellerCommit = (update: StorytellerUpdate) => void;

const BLOCKED_RETRY_SECONDS = 60;
const RETRY_SECONDS = 5;
const CONFIRMATION_MS = 2_400;

type SyncState = {
  snapshot: StorytellerSnapshot;
  refreshError: AppError | null;
  saveState: "idle" | "saving" | "error";
  pendingCount: number;
  memoryOnly: boolean;
  canDiscard: boolean;
  isRefreshing: boolean;
  recovering: boolean;
  justSynced: boolean;
};

export function createStorytellerSync(
  gameCode: string,
  initial: StorytellerSnapshot,
) {
  const journal = pendingEdits(initial.game);
  let server = initial;
  let pending: PendingEdit[] = [];
  let rejected: PendingEdit | undefined;
  let running = false;
  let refreshQueued = false;
  let retryAt = 0;
  let active = false;
  let started = false;
  let successTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  let state: SyncState = {
    snapshot: initial,
    refreshError: null,
    saveState: "idle",
    pendingCount: 0,
    memoryOnly: false,
    canDiscard: false,
    isRefreshing: false,
    recovering: false,
    justSynced: false,
  };

  function publish(changes: Partial<SyncState>) {
    state = {
      ...state,
      ...changes,
      pendingCount: pending.length,
      canDiscard: rejected !== undefined,
      memoryOnly: pending.some((item) => !item.persisted),
    };
    listeners.forEach((listener) => listener());
  }

  function projected() {
    return pending.reduce(
      (snapshot, entry) => applyEdit(snapshot, entry.edit),
      server,
    );
  }

  async function read() {
    refreshQueued = false;
    const { snapshot } = await fetchStorytellerGame(gameCode);
    // A join code can be reused after the original game expires.
    if (snapshot.game.createdAt !== initial.game.createdAt)
      throw new AppError("not_found", "This game is no longer available.");
    if (snapshot.game.version < server.game.version)
      throw new AppError("conflict", "Waiting for the latest game version.");
    server = snapshot;
    publish({ snapshot: projected() });
  }

  function acknowledge(entry: PendingEdit) {
    journal.remove(entry);
    pending.shift();
    publish({ snapshot: projected() });
  }

  async function write(entry: PendingEdit) {
    const patch = patchForEdit(server, entry.edit);
    if (!Object.keys(patch).length) return;
    try {
      const result = await updateStorytellerGame(gameCode, {
        ...patch,
        expectedVersion: server.game.version,
      });
      server = result.snapshot;
    } catch (cause) {
      // Only a rejected write can authorize discarding this specific edit.
      if (cause instanceof AppError && cause.code === "invalid_input")
        rejected = entry;
      throw cause;
    }
  }

  async function saveNext(entry: PendingEdit) {
    // A different tab may already have flushed this entry.
    if (journal.acknowledged(entry)) {
      await read();
      acknowledge(entry);
      return;
    }
    try {
      await write(entry);
    } catch (cause) {
      if (!(cause instanceof AppError) || cause.code !== "conflict")
        throw cause;
      // Rebase once against the latest version. Further conflicts back off.
      await read();
      if (!active) return;
      if (!journal.acknowledged(entry)) await write(entry);
    }
    acknowledge(entry);
  }

  // Serialize reads and writes. Every retry starts with a fresh authorized
  // read, including after a lost PATCH response or intermediary HTML 403.
  async function sync(readFirst: boolean) {
    if (!active || rejected || isTerminalGameError(state.refreshError)) return;
    if (running) {
      if (readFirst) refreshQueued = true;
      return;
    }
    running = true;
    const recovering =
      state.recovering || (state.refreshError !== null && pending.length > 0);
    publish({ isRefreshing: readFirst, recovering });
    try {
      if (readFirst) await read();
      while (active && pending.length) await saveNext(pending[0]!);
      retryAt = 0;
      const justSynced = state.recovering && !pending.length;
      publish({
        saveState: "idle",
        refreshError: null,
        isRefreshing: false,
        recovering: false,
        justSynced: justSynced || state.justSynced,
      });
      if (justSynced && active) {
        clearTimeout(successTimer);
        successTimer = setTimeout(
          () => publish({ justSynced: false }),
          CONFIRMATION_MS,
        );
      }
    } catch (cause) {
      const error = toAppError(cause, "Unable to sync the game.");
      const delay =
        error.code === "access_blocked" ? BLOCKED_RETRY_SECONDS : RETRY_SECONDS;
      retryAt =
        Date.now() + Math.max(delay, error.retryAfterSeconds ?? 0) * 1000;
      refreshQueued = false;
      publish({
        refreshError: error,
        saveState: pending.length ? "error" : "idle",
        recovering: pending.length > 0,
        isRefreshing: false,
        justSynced: false,
      });
    } finally {
      running = false;
    }
    if (refreshQueued && active) await sync(true);
  }

  const commit: StorytellerCommit = (update) => {
    if (isTerminalGameError(state.refreshError)) return;
    const current = state.snapshot;
    const edit = createEdit(
      current,
      typeof update === "function" ? update(current) : update,
    );
    if (!Object.keys(edit).length) return;
    pending.push(journal.append(edit));
    publish({
      snapshot: applyEdit(current, edit),
      saveState: state.refreshError ? "error" : "saving",
      recovering: state.refreshError !== null || state.recovering,
      justSynced: false,
    });
    if (!state.refreshError) void sync(false);
  };

  function requestRefresh() {
    if (Date.now() < retryAt) return;
    return sync(true);
  }

  function start() {
    active = true;
    if (!started) {
      started = true;
      pending = journal.restore();
      if (pending.length) {
        publish({
          snapshot: projected(),
          recovering: true,
          saveState: "saving",
        });
        void sync(true);
      }
    }
    function onOffline() {
      if (state.refreshError || running) return;
      publish({
        refreshError: new AppError("network", "Offline"),
        justSynced: false,
      });
    }
    if (!navigator.onLine) onOffline();
    function onOnline() {
      if (state.refreshError?.code === "network") void sync(true);
      else void requestRefresh();
    }
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      clearTimeout(successTimer);
    };
  }

  function discardRejectedEdit() {
    if (!rejected || running || rejected !== pending[0]) return;
    const entry = rejected;
    rejected = undefined;
    acknowledge(entry);
    publish({ refreshError: null, recovering: pending.length > 0 });
    void sync(true);
  }

  return {
    start,
    commit,
    requestRefresh,
    discardRejectedEdit,
    refresh: () => sync(true),
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
  };
}
