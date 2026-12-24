"use client";

import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";

import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const referencePanel = {
  id: "script",
  label: "Reference",
  shortcut: "R",
  icon: (
    <BookOpen>
      <path
        className="reference-page"
        d="M12 5Q14 3 19 3V19Q15 19 12 21Z"
        strokeWidth="1.2"
      />
    </BookOpen>
  ),
} as const;

export type GrimoirePanelTab = {
  id: string;
  icon: ReactNode;
  label: string;
  displayLabel?: string;
  shortcut?: string;
  active?: boolean;
  onClick: () => void;
};

export function GrimoirePanelTabs({
  tabs,
  sheetOpen,
  orientation = "vertical",
  className,
}: {
  tabs: GrimoirePanelTab[];
  sheetOpen: boolean;
  orientation?: "horizontal" | "vertical";
  className?: string;
}) {
  return (
    <nav
      className={cn(
        "grimoire-panel-tabs global-dock",
        sheetOpen && "is-sheet-open",
        className,
      )}
      aria-label="Grimoire Panels"
      data-orientation={orientation}
    >
      {tabs.map((tab) => {
        const button = (
          <button
            key={tab.id}
            type="button"
            aria-label={tab.label}
            aria-keyshortcuts={tab.shortcut}
            aria-pressed={tab.active}
            className={cn("panel-tab-button", tab.active && "is-active")}
            data-panel-tab={tab.id}
            onClick={tab.onClick}
          >
            <span className="panel-tab-icon" aria-hidden="true">
              {tab.icon}
            </span>
            <span className="panel-tab-label">
              {tab.displayLabel ?? tab.label}
            </span>
          </button>
        );

        if (!tab.shortcut) return button;

        return (
          <Tooltip
            key={tab.id}
            content={tab.label}
            shortcuts={[tab.shortcut]}
            side={orientation === "vertical" ? "left" : "top"}
          >
            {button}
          </Tooltip>
        );
      })}
    </nav>
  );
}
