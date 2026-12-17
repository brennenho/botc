"use client";

import { useLayoutEffect, useRef } from "react";

import type { GuideStep } from "@/hooks/use-grimoire-view";
import { placeGuide } from "@/lib/storyteller-guide-layout";

export function useGuidePlacement(
  step: GuideStep,
  seatId: string | null,
  panelOpen: boolean,
  pinned: boolean,
) {
  const cardRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const card = cardRef.current!;
    const shell = card.closest(".storyteller-shell")!;
    const anchor = shell.querySelector(
      step === "token" ? ".player-context-menu" : `[data-panel-tab="${step}"]`,
    );
    if (!anchor) {
      card.removeAttribute("style");
      delete card.dataset.side;
      delete card.dataset.compact;
      return;
    }
    const board = shell.querySelector(".grimoire-workspace")!;
    const dock = shell.querySelector(".global-dock");
    const toolbar = shell.querySelector(".toolbar-brand");
    const token =
      step === "token"
        ? shell.querySelector(".player-token.is-selected")
        : null;

    const position = () => {
      const { top, bottom } = board.getBoundingClientRect();
      const layout = placeGuide({
        anchor: anchor.getBoundingClientRect(),
        token: token?.getBoundingClientRect(),
        reminders: token
          ? Array.from(
              board.querySelectorAll('[data-guide-target="reminder"]'),
              (reminder) => reminder.getBoundingClientRect(),
            )
          : [],
        toolbar: toolbar?.getBoundingClientRect(),
        rightEdge: dock?.getBoundingClientRect().left ?? window.innerWidth,
        topEdge: top,
        bottomEdge: bottom,
        measureHeight(width, compact) {
          card.style.width = width + "px";
          card.toggleAttribute("data-compact", compact);
          return card.offsetHeight;
        },
      });
      card.dataset.side = layout.side;
      card.style.left = layout.left + "px";
      card.style.top = layout.top + "px";
      card.style.setProperty("--pointer-y", layout.pointerY + "px");
    };

    position();
    let frame = 0;
    const schedulePosition = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const resize = new ResizeObserver(schedulePosition);
    for (const element of [anchor, board, card, token, toolbar]) {
      if (element) resize.observe(element);
    }
    // Dragging a seat moves its menu without resizing it.
    const placement = new MutationObserver(schedulePosition);
    if (token) {
      placement.observe(anchor, { attributeFilter: ["style"] });
      // Adding or moving a reminder can change what the guide needs to leave clear.
      placement.observe(board, {
        childList: true,
        subtree: true,
        attributeFilter: ["data-guide-target"],
      });
    }
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      placement.disconnect();
    };
  }, [step, seatId, panelOpen, pinned]);

  return cardRef;
}
