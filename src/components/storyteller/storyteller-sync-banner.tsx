import { Check, CircleAlert, CloudOff, RotateCw, WifiOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { useStorytellerGame } from "@/hooks/use-storyteller-game";
import { MAX_PLAYERS } from "@/lib/game-data/constants";

type StorytellerGame = ReturnType<typeof useStorytellerGame>;

function syncMessage({
  refreshError,
  pendingCount,
  memoryOnly,
  retrying,
  saveState,
}: StorytellerGame) {
  if (saveState === "player_not_added")
    return {
      title: `Couldn’t add the player. All ${MAX_PLAYERS} seats were taken.`,
      icon: <CircleAlert aria-hidden="true" />,
    };
  if (saveState === "synced")
    return { title: "All changes synced", icon: <Check aria-hidden="true" /> };
  if (!refreshError && saveState !== "pending") return null;

  const count = pendingCount === 1 ? "1 change" : `${pendingCount} changes`;
  if (memoryOnly)
    return {
      title: "Keep this tab open",
      detail: `${count} pending`,
      icon: <CircleAlert aria-hidden="true" />,
    };
  if (!refreshError)
    return {
      title: "Saved locally",
      detail: "Attempting to sync",
      icon: <CloudOff aria-hidden="true" />,
    };
  if (retrying)
    return {
      title: "Syncing",
      detail: pendingCount ? count : undefined,
      icon: <Spinner />,
    };

  if (refreshError.code === "network")
    return {
      title: "Offline",
      detail: pendingCount
        ? `${count} will sync when you reconnect`
        : "You can keep editing.",
      shortDetail: pendingCount ? `${count} saved on this device` : undefined,
      icon: <WifiOff aria-hidden="true" />,
    };

  return {
    title: pendingCount ? "Saved on this device" : "Sync paused",
    detail: pendingCount ? `${count} pending` : "You can keep editing.",
    icon: <CloudOff aria-hidden="true" />,
  };
}

export function StorytellerSyncBanner({ game }: { game: StorytellerGame }) {
  const message = syncMessage(game);
  if (!message) return null;
  const { icon, title, detail, shortDetail } = message;
  const { refreshError, memoryOnly, retrying, saveState } = game;

  return (
    <aside
      className="grimoire-sync"
      role={memoryOnly || saveState === "player_not_added" ? "alert" : "status"}
      aria-atomic="true"
    >
      {icon}
      <div className="grimoire-sync-copy">
        <strong>{title}</strong>
        {detail && (
          <span className={shortDetail ? "grimoire-sync-full" : undefined}>
            {detail}
          </span>
        )}
        {shortDetail && (
          <span className="grimoire-sync-short">{shortDetail}</span>
        )}
      </div>
      {refreshError && !retrying && (
        <Button
          type="button"
          size="sm"
          variant="quiet"
          onClick={() => void game.refresh()}
        >
          <RotateCw aria-hidden="true" />
          Retry
        </Button>
      )}
    </aside>
  );
}
