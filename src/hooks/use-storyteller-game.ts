"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useGameInvalidation } from "@/hooks/use-game-invalidation";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { createStorytellerSync } from "@/lib/storyteller-sync";

export type {
  StorytellerUpdate,
  StorytellerCommit,
} from "@/lib/storyteller-sync";

export function useStorytellerGame(
  gameCode: string,
  initialSnapshot: StorytellerSnapshot,
) {
  const [sync] = useState(() =>
    createStorytellerSync(gameCode, initialSnapshot),
  );
  const state = useSyncExternalStore(
    sync.subscribe,
    sync.getState,
    sync.getState,
  );
  useEffect(() => sync.start(), [sync]);
  useGameInvalidation({ gameCode, onInvalidate: sync.requestRefresh });

  return {
    ...state,
    commit: sync.commit,
    refresh: sync.refresh,
    discardRejectedEdit: sync.discardRejectedEdit,
  };
}
