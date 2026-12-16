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
  replayOrder,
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
  const deferredUntil = new WeakMap<PendingEdit, number>();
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
    isRefreshing: false,
    recovering: false,
    justSynced: false,
  };

  function publish(changes: Partial<SyncState>) {
    state = {
      ...state,
      ...changes,
      pendingCount: pending.length,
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

  async function saveAt(
    index: number,
    retry = true,
  ): Promise<"saved" | "replaces" | "wait"> {
    const entry = pending[index]!;
    if (journal.acknowledged(entry)) {
      await read();
      return "saved";
    }

    const order =
      index === 0
        ? "independent"
        : replayOrder(
            server,
            pending.slice(0, index).map((item) => item.edit),
            entry.edit,
          );
    if (order === "wait") return "wait";

    const result = order === "replaces" ? "replaces" : "saved";
    const patch = patchForEdit(server, entry.edit);
    if (!Object.keys(patch).length) return result;
    if (Date.now() < (deferredUntil.get(entry) ?? 0)) return "wait";

    try {
      const { snapshot } = await updateStorytellerGame(gameCode, {
        ...patch,
        expectedVersion: server.game.version,
      });
      server = snapshot;
      return result;
    } catch (cause) {
      if (!(cause instanceof AppError)) throw cause;
      const firstRejection =
        cause.code === "invalid_input" &&
        !deferredUntil.has(entry) &&
        !cause.retryAfterSeconds;
      if (retry && (cause.code === "conflict" || firstRejection)) {
        await read();
        if (!active) return "wait";
        return saveAt(index, false);
      }
      // A repeated rejection stays on this device. Let the normal
      // reconciliation poll retry it without delaying unrelated edits.
      if (cause.code !== "invalid_input") throw cause;
      const delay = Math.max(
        BLOCKED_RETRY_SECONDS,
        cause.retryAfterSeconds ?? 0,
      );
      deferredUntil.set(entry, Date.now() + delay * 1000);
      return "wait";
    }
  }

  // Serialize reads and writes. Resume after a connection failure with an
  // authorized read, including after a lost PATCH response or an HTML 403.
  async function sync(readFirst: boolean) {
    if (!active || isTerminalGameError(state.refreshError)) return;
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
      let index = 0;
      while (active && index < pending.length) {
        const result = await saveAt(index);
        if (result === "wait") {
          index++;
          continue;
        }
        const saved =
          result === "replaces"
            ? pending.splice(0, index + 1)
            : pending.splice(index, 1);
        saved.forEach(journal.remove);
        if (result === "replaces") index = 0;
        publish({ snapshot: projected() });
      }
      retryAt = 0;
      const justSynced = state.recovering && !pending.length;
      publish({
        saveState: pending.length ? "error" : "idle",
        refreshError: null,
        isRefreshing: false,
        recovering: pending.length > 0,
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

  return {
    start,
    commit,
    requestRefresh,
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
