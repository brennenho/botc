import { Check, CircleAlert, CloudOff, RotateCw, WifiOff } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { useStorytellerGame } from "@/hooks/use-storyteller-game";

type StorytellerGame = ReturnType<typeof useStorytellerGame>;

type Message = {
  title: string;
  icon: ReactNode;
  detail?: string;
  shortDetail?: string;
};

function syncMessage(game: StorytellerGame): Message | null {
  const {
    refreshError,
    pendingCount,
    memoryOnly,
    isRefreshing,
    recovering,
    justSynced,
  } = game;
  if (justSynced)
    return { title: "All changes synced", icon: <Check aria-hidden="true" /> };
  if (!refreshError && !recovering) return null;
  const count = pendingCount === 1 ? "1 change" : `${pendingCount} changes`;
  if (memoryOnly)
    return {
      title: "Keep this tab open",
      detail: `${count} pending`,
      icon: <CircleAlert aria-hidden="true" />,
    };
  if (recovering && !refreshError && pendingCount)
    return {
      title: "Saved on this device",
      detail: "We’ll keep trying to sync.",
      icon: <CloudOff aria-hidden="true" />,
    };
  if (isRefreshing)
    return {
      title: "Syncing",
      detail: pendingCount ? count : undefined,
      icon: <Spinner />,
    };

  if (refreshError?.code === "network")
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
  const { refreshError, memoryOnly, isRefreshing } = game;

  return (
    <aside
      className="grimoire-sync"
      role={memoryOnly ? "alert" : "status"}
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
      {refreshError && !isRefreshing && (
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
