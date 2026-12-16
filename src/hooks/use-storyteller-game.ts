"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useGameInvalidation } from "@/hooks/use-game-invalidation";
import type { StorytellerSnapshot } from "@/lib/game-data/types";
import { createStorytellerSync } from "@/lib/storyteller-sync";

export function useStorytellerGame(initialSnapshot: StorytellerSnapshot) {
  const [sync] = useState(() => createStorytellerSync(initialSnapshot));
  const state = useSyncExternalStore(
    sync.subscribe,
    sync.getState,
    sync.getState,
  );
  useEffect(() => sync.start(), [sync]);
  useGameInvalidation({
    gameCode: initialSnapshot.game.joinCode,
    onInvalidate: sync.requestRefresh,
  });

  return {
    ...state,
    commit: sync.commit,
    refresh: sync.refresh,
  };
}
