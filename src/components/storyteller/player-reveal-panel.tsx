"use client";

import { InformationTokenIcon } from "@/components/storyteller/information-token-icon";
import { Button } from "@/components/ui/button";
import { roleById } from "@/lib/game-data";
import type { GameToken, Seat } from "@/lib/game-data/types";
import {
  DEMON_BLUFF_COUNT,
  getDemonBluffCount,
  type PlayerReveal,
  type RoleRevealHeading,
} from "@/lib/player-reveal";
import { cn } from "@/lib/utils";

export function PlayerRevealPanel({
  seats,
  gameTokens,
  onReveal,
  onChooseRole,
}: {
  seats: Seat[];
  gameTokens: GameToken[];
  onReveal: (reveal: PlayerReveal) => void;
  onChooseRole: (heading: RoleRevealHeading) => void;
}) {
  const minionCount = seats.filter(
    (seat) => seat.roleId && roleById.get(seat.roleId)?.team === "minion",
  ).length;
  const demon = seats.find(
    (seat) => seat.roleId && roleById.get(seat.roleId)?.team === "demon",
  );
  const bluffCount = getDemonBluffCount(gameTokens);
  const bluffsReady = bluffCount === DEMON_BLUFF_COUNT;

  return (
    <div className="player-reveal-panel">
      <RevealSection title="Information tokens" className="is-token-board">
        <RevealAction
          icon={<InformationTokenIcon type="you-are" />}
          title="You are"
          guideTarget
          layout="tile"
          onClick={() => onChooseRole("You are")}
        />
        <RevealAction
          icon={<InformationTokenIcon type="this-player-is" />}
          title="This player is"
          layout="tile"
          onClick={() => onChooseRole("This player is")}
        />
        <RevealAction
          icon={<InformationTokenIcon type="selected-you" />}
          title="Selected you"
          layout="tile"
          wide
          onClick={() => onChooseRole("This character selected you")}
        />
        <RevealAction
          icon={<InformationTokenIcon type="did-vote" />}
          title="Did you vote today?"
          layout="tile"
          onClick={() =>
            onReveal({ type: "question", question: "Did you vote today?" })
          }
        />
        <RevealAction
          icon={<InformationTokenIcon type="did-nominate" />}
          title="Did you nominate today?"
          layout="tile"
          onClick={() =>
            onReveal({
              type: "question",
              question: "Did you nominate today?",
            })
          }
        />
        <RevealAction
          icon={<InformationTokenIcon type="good" />}
          title="You are good"
          layout="tile"
          tone="good"
          onClick={() => onReveal({ type: "alignment", alignment: "good" })}
        />
        <RevealAction
          icon={<InformationTokenIcon type="evil" />}
          title="You are evil"
          layout="tile"
          tone="evil"
          onClick={() => onReveal({ type: "alignment", alignment: "evil" })}
        />
      </RevealSection>

      <RevealSection title="Setup info" className="is-setup-board">
        <RevealAction
          icon={<InformationTokenIcon type="demon" />}
          title="Evil Traveller information"
          description={
            demon
              ? `Demon: ${demon.playerName} · No Minions or bluffs`
              : "Assign a Demon to enable"
          }
          disabled={!demon}
          layout="tile"
          onClick={() => onReveal({ type: "traveller-information" })}
        />
        <RevealAction
          icon={<InformationTokenIcon type="demon" />}
          title="Demon information"
          description={
            demon
              ? `${minionCount} ${minionCount === 1 ? "Minion" : "Minions"} · ${bluffCount} of ${DEMON_BLUFF_COUNT} bluffs set`
              : "Assign a Demon to enable"
          }
          disabled={!demon || !bluffsReady}
          layout="tile"
          onClick={() => onReveal({ type: "demon-information" })}
        />
        <RevealAction
          icon={<InformationTokenIcon type="minions" />}
          title="Minion information"
          description={
            !demon
              ? "Assign a Demon to enable"
              : minionCount === 0
                ? "Assign a Minion to enable"
                : `${minionCount} ${minionCount === 1 ? "Minion" : "Minions"} · Demon: ${demon.playerName}`
          }
          disabled={!demon || minionCount === 0}
          layout="tile"
          onClick={() => onReveal({ type: "minion-information" })}
        />
        <RevealAction
          icon={<InformationTokenIcon type="bluffs" />}
          title="Demon bluffs"
          description={`${bluffCount} of ${DEMON_BLUFF_COUNT} bluffs set`}
          disabled={!bluffsReady}
          layout="tile"
          onClick={() => onReveal({ type: "demon-bluffs" })}
        />
      </RevealSection>
    </div>
  );
}

function RevealSection({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("player-reveal-panel-section", className)}>
      <h3 className="utility-label">{title}</h3>
      <div className="player-reveal-action-list">{children}</div>
    </section>
  );
}

function RevealAction({
  icon,
  title,
  guideTarget,
  description,
  disabled,
  layout = "row",
  tone,
  wide,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  guideTarget?: boolean;
  description?: string;
  disabled?: boolean;
  layout?: "row" | "tile";
  tone?: "good" | "evil";
  wide?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="quiet"
      focusStyle="surface"
      className="player-reveal-action"
      data-guide-target={guideTarget ? "info" : undefined}
      data-layout={layout}
      data-tone={tone}
      data-wide={wide ? true : undefined}
      disabled={disabled}
      aria-label={description ? `${title}: ${description}` : title}
      onClick={onClick}
    >
      <span className="player-reveal-action-icon">{icon}</span>
      <span className="player-reveal-action-copy">
        <strong>{title}</strong>
        {description ? <small>{description}</small> : null}
      </span>
    </Button>
  );
}
