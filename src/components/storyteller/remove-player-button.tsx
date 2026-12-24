"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";

const removeIcon = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    overflow="visible"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 6v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6M10 11v6M14 11v6" />
    <path
      className="trash-lid"
      d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
    />
  </svg>
);

type ConfirmRemoveButtonProps = {
  itemLabel: string;
  idleLabel: string;
  onRemove: () => void;
  display?: "icon" | "label";
  className?: string;
};

export function ConfirmRemoveButton({
  itemLabel,
  idleLabel,
  onRemove,
  display = "label",
  className,
}: ConfirmRemoveButtonProps) {
  const [armed, setArmed] = useState(false);
  const confirmLabel = `Click Again to Remove ${itemLabel}`;

  useEffect(() => setArmed(false), [itemLabel]);

  useEffect(() => {
    if (!armed) return;
    const timeout = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timeout);
  }, [armed]);

  function handleClick() {
    if (armed) {
      onRemove();
      setArmed(false);
      return;
    }
    setArmed(true);
  }

  const sharedProps = {
    "aria-pressed": armed,
    onClick: handleClick,
    className: cn("remove-player-button", armed && "is-confirming", className),
  };

  if (display === "icon") {
    return (
      <IconButton
        label={armed ? confirmLabel : idleLabel}
        size="sm"
        variant="danger"
        tooltipSide="left"
        {...sharedProps}
      >
        {removeIcon}
      </IconButton>
    );
  }

  return (
    <Button size="sm" variant="danger" {...sharedProps}>
      {removeIcon}
      {armed ? "Click Again to Remove" : idleLabel}
    </Button>
  );
}

export function RemovePlayerButton({
  playerName,
  ...props
}: Omit<ConfirmRemoveButtonProps, "itemLabel" | "idleLabel"> & {
  playerName: string;
}) {
  return (
    <ConfirmRemoveButton
      itemLabel={playerName}
      idleLabel={`Remove ${props.display === "icon" ? playerName : "Player"}`}
      {...props}
    />
  );
}
