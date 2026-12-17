"use client";

import { useLayoutEffect, useRef } from "react";

import type { GuideStep } from "@/hooks/use-grimoire-view";
import { placeBoardGuide, placeGuide } from "@/lib/storyteller-guide-layout";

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
    const anchor =
      step === "arrange"
        ? null
        : shell.querySelector(
            step === "token"
              ? ".player-context-menu"
              : `[data-panel-tab="${step}"]`,
          );
    if (!anchor) {
      card.removeAttribute("style");
      delete card.dataset.side;
      delete card.dataset.compact;
      if (step !== "arrange" && step !== "token") return;
    }
    const board = shell.querySelector(".grimoire-workspace")!;
    const dock = shell.querySelector(".global-dock");
    const toolbar = shell.querySelector(".toolbar-brand");
    const token =
      step === "token"
        ? shell.querySelector(".player-token.is-selected")
        : null;

    const position = () => {
      const bounds = board.getBoundingClientRect();
      const rightEdge = dock?.getBoundingClientRect().left ?? bounds.right;
      if (!anchor) {
        const location = placeBoardGuide(
          {
            left: bounds.left,
            right: rightEdge,
            top: bounds.top,
            bottom: bounds.bottom,
          },
          card.getBoundingClientRect(),
          Array.from(
            board.querySelectorAll(
              ".canvas-player-position, .canvas-reminder-position",
            ),
            (item) => item.getBoundingClientRect(),
          ),
        );
        card.style.bottom = "auto";
        card.style.left = location.left + "px";
        card.style.top = location.top + "px";
        return;
      }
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
        rightEdge,
        topEdge: bounds.top,
        bottomEdge: bounds.bottom,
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
      if (board.querySelector("[data-dragging]")) return;
      frame = requestAnimationFrame(position);
    };
    const resize = new ResizeObserver(schedulePosition);
    for (const element of [anchor, board, card, token, toolbar]) {
      if (element) resize.observe(element);
    }
    // Dragging a seat moves its menu without resizing it.
    const placement = new MutationObserver(schedulePosition);
    if (token && anchor) {
      placement.observe(anchor, { attributeFilter: ["style"] });
    }
    if (token || !anchor) {
      // Recheck space after a drop or when a reminder changes hands.
      placement.observe(board, {
        childList: true,
        subtree: true,
        attributeFilter: ["data-guide-target", "data-dragging"],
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
