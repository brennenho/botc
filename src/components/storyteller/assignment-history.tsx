import { ChevronRight, Layers } from "lucide-react";

import { TokenIcon } from "@/components/storyteller/token-icon";
import { roleById } from "@/lib/game-data";
import type { CharacterAssignments } from "@/lib/game-data/types";

function roleName(id: string | null) {
  return id ? (roleById.get(id)?.name ?? id) : null;
}

export function AssignmentHistory({
  assignments,
}: {
  assignments: CharacterAssignments;
}) {
  if (assignments.length === 1) {
    const { playerName, fromRoleId, toRoleId } = assignments[0];
    const from = roleName(fromRoleId);
    const to = roleName(toRoleId);
    const description = !from
      ? ` was assigned the ${to}`
      : !to
        ? `’s ${from} assignment was cleared`
        : ` changed from ${from} to ${to}`;
    return (
      <>
        <TokenIcon
          role={roleById.get(toRoleId ?? fromRoleId ?? "")}
          className="game-timeline-character"
        />
        <span>
          <strong>{playerName}</strong>
          {description}
        </span>
      </>
    );
  }

  const assigned = assignments.every((change) => change.fromRoleId === null);
  const cleared = assignments.every((change) => change.toRoleId === null);
  const summary = assigned
    ? "characters assigned"
    : cleared
      ? "assignments cleared"
      : "assignments changed";
  return (
    <>
      <Layers
        className="game-timeline-marker"
        data-marker="assignments"
        aria-hidden="true"
      />
      <details className="group">
        <summary className="flex min-h-[26px] cursor-pointer list-none items-center gap-1 rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] [&::-webkit-details-marker]:hidden">
          <strong>
            {assignments.length} {summary}
          </strong>
          <ChevronRight
            className="size-3.5 shrink-0 text-[var(--ink-muted)] group-open:rotate-90"
            aria-hidden="true"
          />
        </summary>
        <dl className="mt-1 grid grid-cols-[fit-content(50%)_minmax(0,1fr)] gap-x-2 gap-y-1.5 pb-1">
          {assignments.map(({ seatId, playerName, fromRoleId, toRoleId }) => (
            <div
              key={seatId}
              className="col-span-full grid grid-cols-subgrid items-baseline"
            >
              <dt>{playerName}</dt>
              <dd className="text-xs text-[var(--ink-muted)]">
                {assigned || cleared
                  ? roleName(toRoleId ?? fromRoleId)
                  : `${roleName(fromRoleId) ?? "Unassigned"} → ${roleName(toRoleId) ?? "Unassigned"}`}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
