import { Flag, Heart, Moon, Scale, Skull, Sun, Undo2 } from "lucide-react";
import type { ComponentProps } from "react";

import { AssignmentHistory } from "@/components/storyteller/assignment-history";
import { NightOrderPanel } from "@/components/storyteller/night-order-sheet";
import {
  NightPhaseControls,
  type PhaseControlsProps,
} from "@/components/storyteller/night-phase-controls";
import { ReminderToken } from "@/components/storyteller/reminder-token";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { usePersistedState } from "@/hooks/use-persisted-state";
import type { GameEvent } from "@/lib/game-data/types";
import { isPhaseReturn, phaseLabel } from "@/lib/game-phase";

const eventTime = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const historyIcons = { day: Sun, night: Moon, setup: Flag, return: Undo2 };
const alignmentNames = { good: "Good", evil: "Evil" };

type PhaseDetail = Exclude<GameEvent, { kind: "phase_started" }>;
type HistoryOrder = "newest" | "oldest";

const historyOrderOptions = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
] as const;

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
    details: PhaseDetail[];
  }[] = [];
  let details: PhaseDetail[] = [];

  // History is newest first. Each phase start closes its own group, even on a return.
  for (const [index, event] of events.entries()) {
    if (event.kind !== "phase_started") details.push(event);
    if (event.kind === "phase_started" || index === events.length - 1) {
      groups.push({
        anchor: event,
        returned: isPhaseReturn(event, events[index + 1]),
        details: order === "oldest" ? details.reverse() : details,
      });
      details = [];
    }
  }
  return order === "oldest" ? groups.reverse() : groups;
}

function EventTime({ at }: { at: string }) {
  return <time dateTime={at}>{eventTime.format(new Date(at))}</time>;
}

function HistoryEntry({ event }: { event: PhaseDetail }) {
  if (event.kind === "alignment_changed") {
    const { playerName, from, to } = event.alignmentChange;
    return (
      <li>
        <Scale
          className="game-timeline-marker"
          data-marker={to}
          aria-hidden="true"
        />
        <span>
          <strong>{playerName}</strong> changed from {alignmentNames[from]} to{" "}
          {alignmentNames[to]}
        </span>
        <EventTime at={event.occurredAt} />
      </li>
    );
  }

  if (event.kind === "character_assignments_changed") {
    return (
      <li>
        <AssignmentHistory
          assignments={event.assignments}
          time={<EventTime at={event.occurredAt} />}
        />
      </li>
    );
  }

  if (event.kind === "player_status_changed") {
    const { playerName, alive } = event.playerStatus;
    const Icon = alive ? Heart : Skull;
    return (
      <li>
        <Icon
          className="game-timeline-marker"
          data-marker={alive ? "alive" : "dead"}
          aria-hidden="true"
        />
        <span>
          <strong>{playerName}</strong> marked {alive ? "alive" : "dead"}
        </span>
        <EventTime at={event.occurredAt} />
      </li>
    );
  }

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
      <Select
        label="History order"
        variant="quiet"
        className="relative mx-2.5 mt-2 mb-3 h-8 gap-1 self-start px-2 text-xs pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:h-11"
        options={historyOrderOptions}
        value={order}
        onValueChange={setOrder}
      />
      <ol aria-label="Game history" role="list" className="game-timeline">
        {groupHistory(events, order).map(({ anchor, returned, details }) => {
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
              {details.length > 0 && (
                <ol
                  className="game-timeline-details"
                  role="list"
                  aria-label={`${phase} events`}
                >
                  {details.map((event) => (
                    <HistoryEntry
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

export type GamePanelView = {
  tab: "night" | "history";
  showStartForm: boolean;
};

export function GamePanel({
  view,
  onViewChange,
  phaseControls,
  events,
  shortcutsEnabled,
  ...nightOrder
}: ComponentProps<typeof NightOrderPanel> & {
  view: GamePanelView;
  onViewChange: (view: GamePanelView) => void;
  phaseControls: PhaseControlsProps;
  events: GameEvent[];
}) {
  return (
    <Tabs
      label="Game views"
      value={view.tab}
      onValueChange={(nextView) => {
        if (nightOrder.pendingReminder) nightOrder.onCancelReminderPlacement();
        onViewChange({ ...view, tab: nextView });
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
                shortcutsEnabled={shortcutsEnabled && view.tab === "night"}
              />
              <NightPhaseControls
                {...phaseControls}
                showStartForm={view.showStartForm}
                onShowStartFormChange={(showStartForm) =>
                  onViewChange({ ...view, showStartForm })
                }
              />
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
