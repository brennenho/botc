import { Flag, Moon, Sun, Undo2 } from "lucide-react";
import { useState, type ComponentProps } from "react";

import { NightOrderPanel } from "@/components/storyteller/night-order-sheet";
import {
  NightPhaseControls,
  type PhaseControlsProps,
} from "@/components/storyteller/night-phase-controls";
import { ReminderToken } from "@/components/storyteller/reminder-token";
import { Tabs } from "@/components/ui/tabs";
import { usePersistedState } from "@/hooks/use-persisted-state";
import type { GameEvent } from "@/lib/game-data/types";
import { isPhaseReturn, phaseLabel } from "@/lib/game-phase";

const eventTime = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const historyIcons = { day: Sun, night: Moon, setup: Flag, return: Undo2 };

type ReminderEvent = Exclude<GameEvent, { kind: "phase_started" }>;
type HistoryOrder = "newest" | "oldest";

const defaultHistoryOrder = (): HistoryOrder => "newest";
const historyOrderCodec = {
  parse: (value: string): HistoryOrder =>
    value === "oldest" ? "oldest" : "newest",
  stringify: String,
};

function groupHistory(events: GameEvent[], order: HistoryOrder) {
  const groups: {
    anchor: GameEvent;
    returned: boolean;
    reminders: ReminderEvent[];
  }[] = [];
  let reminders: ReminderEvent[] = [];

  // History is newest first. Each phase start closes its own group, even on a return.
  for (const [index, event] of events.entries()) {
    if (event.kind !== "phase_started") reminders.push(event);
    if (event.kind === "phase_started" || index === events.length - 1) {
      groups.push({
        anchor: event,
        returned: isPhaseReturn(event, events[index + 1]),
        reminders: order === "oldest" ? reminders.reverse() : reminders,
      });
      reminders = [];
    }
  }
  return order === "oldest" ? groups.reverse() : groups;
}

function EventTime({ at }: { at: string }) {
  return <time dateTime={at}>{eventTime.format(new Date(at))}</time>;
}

function ReminderEntry({ event }: { event: ReminderEvent }) {
  const { label, playerName, roleId } = event.reminder;
  const action = event.kind === "reminder_placed" ? "Added to" : "Removed from";
  return (
    <li>
      <ReminderToken label={label} roleId={roleId} size="inline" />
      <div>
        <strong>{label}</strong>{" "}
        <small>
          {action} {playerName ?? "the board"}
        </small>
      </div>
      <EventTime at={event.occurredAt} />
    </li>
  );
}

function GameHistory({ events }: { events: GameEvent[] }) {
  const [order, setOrder] = usePersistedState(
    "botc:history-order",
    defaultHistoryOrder,
    historyOrderCodec,
  );
  if (!events.length) {
    return (
      <p className="px-4 py-3 text-sm text-[var(--ink-muted)]">
        No game events yet.
      </p>
    );
  }

  return (
    <>
      <select
        aria-label="History order"
        className="mx-[18px] mt-1 min-h-11 shrink-0 cursor-pointer self-start rounded-sm text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
        value={order}
        onChange={(event) =>
          setOrder(historyOrderCodec.parse(event.target.value))
        }
      >
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
      </select>
      <ol aria-label="Game history" role="list" className="game-timeline">
        {groupHistory(events, order).map(({ anchor, returned, reminders }) => {
          const phase = phaseLabel(anchor);
          const marker = returned ? "return" : anchor.phase;
          const Icon = historyIcons[marker];
          const phaseHeading = (
            <div className="game-timeline-phase">
              <Icon
                className="game-timeline-marker"
                data-marker={marker}
                aria-hidden="true"
              />
              <h3>{returned ? `Returned to ${phase}` : phase}</h3>
              {anchor.kind === "phase_started" && (
                <EventTime at={anchor.occurredAt} />
              )}
            </div>
          );
          return (
            <li key={`${anchor.gameVersion}-${anchor.ordinal}`}>
              {order === "oldest" && phaseHeading}
              {reminders.length > 0 && (
                <ol
                  className="game-timeline-reminders"
                  role="list"
                  aria-label={`${phase} reminders`}
                >
                  {reminders.map((event) => (
                    <ReminderEntry
                      key={`${event.gameVersion}-${event.ordinal}`}
                      event={event}
                    />
                  ))}
                </ol>
              )}
              {order === "newest" && phaseHeading}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function GamePanel({
  phaseControls,
  events,
  shortcutsEnabled,
  ...nightOrder
}: ComponentProps<typeof NightOrderPanel> & {
  phaseControls: PhaseControlsProps;
  events: GameEvent[];
}) {
  const [view, setView] = useState<"night" | "history">("night");

  return (
    <Tabs
      label="Game views"
      value={view}
      onValueChange={(nextView) => {
        if (nightOrder.pendingReminder) nightOrder.onCancelReminderPlacement();
        setView(nextView);
      }}
      tabs={[
        {
          value: "night",
          label: "Night order",
          keepMounted: true,
          content: (
            <>
              <NightOrderPanel
                {...nightOrder}
                shortcutsEnabled={shortcutsEnabled && view === "night"}
              />
              <NightPhaseControls {...phaseControls} />
            </>
          ),
        },
        {
          value: "history",
          label: "History",
          content: <GameHistory events={events} />,
        },
      ]}
    />
  );
}
