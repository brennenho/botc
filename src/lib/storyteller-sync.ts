import { fetchStorytellerGame, updateStorytellerGame } from "@/lib/api";
import { AppError, isTerminalGameError, toAppError } from "@/lib/app-error";
import { MAX_PLAYERS } from "@/lib/game-data/constants";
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

type StorytellerUpdate =
  StorytellerPatch | ((snapshot: StorytellerSnapshot) => StorytellerPatch);
/** Returns whether the update queued a local edit. */
export type StorytellerCommit = (update: StorytellerUpdate) => boolean;

const BLOCKED_RETRY_SECONDS = 60;
const RETRY_SECONDS = 5;
const CONFIRMATION_MS = 2_400;
const WARNING_MS = 6_000;
// Polls and explicit refreshes take priority over any queued broadcast.
const FORCE_REFRESH = Infinity;

type QueuedEdit = PendingEdit & { retryAt?: number };

type SyncState = {
  snapshot: StorytellerSnapshot;
  refreshError: AppError | null;
  saveState: "idle" | "saving" | "pending" | "synced" | "player_not_added";
  pendingCount: number;
  memoryOnly: boolean;
  retrying: boolean;
};

function nextRetry(error: AppError, minimumSeconds: number) {
  return (
    Date.now() + Math.max(minimumSeconds, error.retryAfterSeconds ?? 0) * 1000
  );
}

export function createStorytellerSync(initial: StorytellerSnapshot) {
  const { joinCode, createdAt } = initial.game;
  const journal = pendingEdits(initial.game);
  let server = initial;
  let pending: QueuedEdit[] = [];
  let running = false;
  let queuedVersion = 0;
  let retryAt = 0;
  let active = false;
  let started = false;
  let playerNotAdded = false;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  let state: SyncState = {
    snapshot: initial,
    refreshError: null,
    saveState: "idle",
    pendingCount: 0,
    memoryOnly: false,
    retrying: false,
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
    queuedVersion = 0;
    const { snapshot } = await fetchStorytellerGame(joinCode);
    if (snapshot.game.createdAt !== createdAt)
      throw new AppError("not_found", "This game is no longer available.");
    if (snapshot.game.version < server.game.version)
      throw new AppError("conflict", "Waiting for the latest game version.");
    if (snapshot.game.version === server.game.version) return;
    server = snapshot;
    publish({ snapshot: projected() });
  }

  async function saveAt(
    index: number,
    retry = true,
  ): Promise<ReturnType<typeof replayOrder>> {
    const entry = pending[index]!;
    if (journal.acknowledged(entry)) {
      await read();
      return "independent";
    }

    const order = replayOrder(
      server,
      pending.slice(0, index).map(({ edit }) => edit),
      entry.edit,
    );
    if (order === "wait") return order;
    const patch = patchForEdit(server, entry.edit);
    try {
      if (Object.keys(patch).length) {
        if (entry.retryAt && Date.now() < entry.retryAt) return "wait";
        const { snapshot } = await updateStorytellerGame(joinCode, {
          ...patch,
          expectedVersion: server.game.version,
        });
        server = snapshot;
      }
      // A full roster is only a conflict if the added seat is missing.
      if (
        server.seats.length === MAX_PLAYERS &&
        entry.edit.seats?.added.some(
          ({ id }) => !server.seats.some((seat) => seat.id === id),
        )
      ) {
        playerNotAdded = true;
      }
      return order;
    } catch (cause) {
      if (!(cause instanceof AppError)) throw cause;
      const firstRejection =
        cause.code === "invalid_input" &&
        !entry.retryAt &&
        !cause.retryAfterSeconds;
      if (retry && (cause.code === "conflict" || firstRejection)) {
        await read();
        if (!active) return "wait";
        return saveAt(index, false);
      }
      if (cause.code !== "invalid_input") throw cause;
      entry.retryAt = nextRetry(cause, BLOCKED_RETRY_SECONDS);
      return "wait";
    }
  }

  function finish() {
    retryAt = 0;
    if (
      !state.refreshError &&
      state.saveState !== "saving" &&
      state.pendingCount === pending.length
    )
      return;

    let saveState: SyncState["saveState"] = "idle";
    if (pending.length) saveState = "pending";
    else if (playerNotAdded) {
      saveState = "player_not_added";
      playerNotAdded = false;
    } else if (state.saveState === "pending") saveState = "synced";
    publish({
      snapshot: projected(),
      saveState,
      refreshError: null,
      retrying: false,
    });
    if (
      active &&
      (saveState === "synced" || saveState === "player_not_added")
    ) {
      noticeTimer = setTimeout(
        () => publish({ saveState: "idle" }),
        saveState === "synced" ? CONFIRMATION_MS : WARNING_MS,
      );
    }
  }

  async function sync(refreshVersion = 0) {
    if (!active || isTerminalGameError(state.refreshError)) return;
    if (running) {
      queuedVersion = Math.max(queuedVersion, refreshVersion);
      return;
    }
    running = true;
    if (state.refreshError) publish({ retrying: true });
    try {
      if (refreshVersion > server.game.version) await read();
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
        if (pending.length) publish({ snapshot: projected() });
      }
      finish();
    } catch (cause) {
      const error = toAppError(cause, "Unable to sync the game.");
      retryAt = nextRetry(
        error,
        error.code === "access_blocked" ? BLOCKED_RETRY_SECONDS : RETRY_SECONDS,
      );
      queuedVersion = 0;
      clearTimeout(noticeTimer);
      publish({
        refreshError: error,
        saveState: pending.length ? "pending" : "idle",
        retrying: false,
      });
    } finally {
      running = false;
    }
    // The server broadcasts before returning the snapshot for a save.
    if (queuedVersion > server.game.version) await sync(queuedVersion);
  }

  const commit: StorytellerCommit = (update) => {
    if (isTerminalGameError(state.refreshError)) return false;
    const current = state.snapshot;
    const edit = createEdit(
      current,
      typeof update === "function" ? update(current) : update,
    );
    if (!Object.keys(edit).length) return false;
    clearTimeout(noticeTimer);
    pending.push(journal.append(edit));
    publish({
      snapshot: applyEdit(current, edit),
      saveState:
        state.refreshError || state.saveState === "pending"
          ? "pending"
          : "saving",
    });
    if (!state.refreshError) void sync();
    return true;
  };

  function requestRefresh(version = FORCE_REFRESH) {
    if (Date.now() < retryAt || version <= server.game.version) return;
    return sync(version);
  }

  function start() {
    active = true;
    if (!started) {
      started = true;
      pending = journal.restore();
      if (pending.length) {
        publish({ snapshot: projected(), saveState: "pending" });
        void sync(FORCE_REFRESH);
      }
    }
    function onOffline() {
      if (state.refreshError || running) return;
      clearTimeout(noticeTimer);
      publish({
        refreshError: new AppError("network", "Offline"),
        saveState: pending.length ? "pending" : "idle",
      });
    }
    if (!navigator.onLine) onOffline();
    function onOnline() {
      if (state.refreshError?.code === "network") void sync(FORCE_REFRESH);
      else void requestRefresh();
    }
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      clearTimeout(noticeTimer);
    };
  }

  return {
    start,
    commit,
    requestRefresh,
    refresh: () => sync(FORCE_REFRESH),
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getState: () => state,
  };
}
