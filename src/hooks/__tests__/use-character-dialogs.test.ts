// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useCharacterDialogs } from "@/hooks/use-character-dialogs";
import { createSeat } from "@/lib/game-state";

afterEach(cleanup);

it("keeps the assignment on the same seat across a roster refresh", () => {
  const seat = createSeat(0);
  const chooseRole = vi.fn();
  const { result, rerender } = renderHook(
    (seats) =>
      useCharacterDialogs({
        seats,
        bluffs: [],
        chooseRole,
        completeNightStep: vi.fn(),
      }),
    { initialProps: [seat] },
  );

  act(() => result.current.openSeatPicker(seat.id));
  rerender([createSeat(1), { ...seat, playerName: "Mira", roleId: "chef" }]);
  expect(result.current.picker.title).toBe("Choose a Character for Mira");
  expect(result.current.picker.selectedRoleId).toBe("chef");

  act(() => result.current.picker.onSelect("imp"));
  expect(chooseRole).toHaveBeenCalledExactlyOnceWith(seat.id, "imp");
  expect(result.current.picker.open).toBe(false);
  expect(result.current.reveal).toBeNull();
});

it("keeps the reveal private if the picker reports its close after selection", () => {
  const completeNightStep = vi.fn();
  const { result } = renderHook(() =>
    useCharacterDialogs({
      seats: [],
      bluffs: [],
      chooseRole: vi.fn(),
      completeNightStep,
    }),
  );
  const step = { viewKey: "2:other:alive", entryKey: "scarletwoman" } as const;
  act(() => result.current.openRevealPicker("You are", step));
  const picker = result.current.picker;
  act(() => picker.onSelect("imp"));
  act(() => picker.onOpenChange(false));

  expect(result.current.picker.open).toBe(false);
  expect(result.current.reveal).toEqual({
    type: "role",
    heading: "You are",
    roleId: "imp",
  });
  expect(completeNightStep).not.toHaveBeenCalled();
  act(() => result.current.returnToGrimoire());
  expect(completeNightStep).toHaveBeenCalledExactlyOnceWith(step);
  expect(result.current.reveal).toBeNull();
});
