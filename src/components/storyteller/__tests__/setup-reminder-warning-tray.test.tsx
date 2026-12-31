// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SetupReminderWarningTray } from "@/components/storyteller/setup-reminder-warning-tray";
import { TooltipProvider } from "@/components/ui/tooltip";
import { roleById } from "@/lib/game-data";
import type { SetupReminderWarning } from "@/lib/game-data/types";
import { getReminderDefinition } from "@/lib/reminders";

const warnings: SetupReminderWarning[] = [
  {
    roleId: "washerwoman",
    roleName: "Washerwoman",
    missing: [
      { label: "Townsfolk", count: 1 },
      { label: "Wrong", count: 1 },
    ],
  },
  {
    roleId: "tealady",
    roleName: "Tea Lady",
    missing: [{ label: "Cannot Die", count: 2 }],
  },
];

afterEach(() => cleanup());

describe("SetupReminderWarningTray", () => {
  it("starts placement with the selected reminder and reports missing copies", async () => {
    const user = userEvent.setup();
    const onSelectReminder = vi.fn();
    render(
      <TooltipProvider delay={0} closeDelay={0}>
        <SetupReminderWarningTray
          warnings={warnings}
          placingReminder={false}
          onSelectReminder={onSelectReminder}
        />
      </TooltipProvider>,
    );

    const action = screen.getByRole("button", {
      name: "Place Cannot Die reminder from Tea Lady; 2 copies missing",
    });
    await user.hover(action);
    expect(await screen.findByText("Tea Lady: Cannot Die")).toBeVisible();
    expect(action).not.toHaveAttribute("title");
    expect(action).not.toHaveAttribute("aria-pressed");
    await user.click(action);

    expect(onSelectReminder).toHaveBeenCalledWith(
      getReminderDefinition(roleById.get("tealady")!, "Cannot Die"),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "4 setup reminders missing.",
    );
  });

  it("restores the expanded picker and focus after cancellation", async () => {
    const user = userEvent.setup();
    const onSelectReminder = vi.fn();
    const tray = (placingReminder: boolean) => (
      <SetupReminderWarningTray
        warnings={warnings}
        placingReminder={placingReminder}
        onSelectReminder={onSelectReminder}
      />
    );
    const { rerender } = render(tray(false));

    const summary = screen.getByRole("button", {
      name: "Missing reminders 4",
    });
    await user.click(summary);
    expect(summary).toHaveAttribute("aria-expanded", "true");

    const action = screen.getByRole("button", {
      name: "Place Wrong reminder from Washerwoman; 1 copy missing",
    });

    await user.click(action);
    rerender(tray(true));
    expect(summary).not.toBeVisible();
    expect(action).not.toBeVisible();
    action.blur(); // jsdom keeps focus on hidden buttons.

    rerender(tray(false));
    expect(summary).toHaveAttribute("aria-expanded", "true");
    expect(action).toBeVisible();
    expect(action).toHaveFocus();
  });
});
