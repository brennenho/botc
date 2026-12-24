import { ArrowRightLeft, ChevronRight, Eraser, Shuffle } from "lucide-react";
import type { ReactNode } from "react";

import { TokenIcon } from "@/components/storyteller/token-icon";
import { roleById } from "@/lib/game-data";
import type { CharacterAssignments } from "@/lib/game-data/types";

function roleName(id: string | null) {
  return id ? (roleById.get(id)?.name ?? id) : null;
}

export function AssignmentHistory({
  assignments,
  time,
}: {
  assignments: CharacterAssignments;
  time: ReactNode;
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
        {time}
      </>
    );
  }

  const assigned = assignments.every((change) => change.fromRoleId === null);
  const cleared = assignments.every((change) => change.toRoleId === null);
  const { Icon, summary } = assigned
    ? { Icon: Shuffle, summary: "characters assigned" }
    : cleared
      ? { Icon: Eraser, summary: "assignments cleared" }
      : { Icon: ArrowRightLeft, summary: "assignments changed" };
  return (
    <>
      <Icon
        className="game-timeline-marker"
        data-marker={cleared ? "cleared" : "assignments"}
        aria-hidden="true"
      />
      <details className="assignment-history group">
        <summary className="flex min-h-[26px] cursor-pointer list-none items-center gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] [&::-webkit-details-marker]:hidden">
          <strong>
            {assignments.length} {summary}
          </strong>
          <ChevronRight
            className="size-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-(--motion-standard) ease-(--ease-out) group-open:rotate-90"
            aria-hidden="true"
          />
          {time}
        </summary>
        <table className="assignment-roster">
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">
                {cleared ? "Previous character" : "Character"}
              </th>
            </tr>
          </thead>
          <tbody>
            {assignments.map(({ seatId, playerName, fromRoleId, toRoleId }) => {
              const roleId = toRoleId ?? fromRoleId;
              const role = roleId ? roleById.get(roleId) : null;
              const label =
                assigned || cleared
                  ? (role?.name ?? roleId)
                  : `${roleName(fromRoleId) ?? "Unassigned"} → ${roleName(toRoleId) ?? "Unassigned"}`;
              return (
                <tr key={seatId}>
                  <th scope="row">{playerName}</th>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <TokenIcon
                        role={role}
                        className="assignment-roster-token"
                      />
                      <span>{label}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </>
  );
}
