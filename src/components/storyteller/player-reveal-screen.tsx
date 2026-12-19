"use client";

import { Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CharacterToken } from "@/components/grimoire/character-token";
import { InformationTokenIcon } from "@/components/storyteller/information-token-icon";
import { Button } from "@/components/ui/button";
import { Modal, ModalTitle } from "@/components/ui/modal";
import { roleById, teamLabel } from "@/lib/game-data";
import type { GameToken, Seat } from "@/lib/game-data/types";
import type { PlayerReveal } from "@/lib/player-reveal";
import { cn } from "@/lib/utils";

const roleIcons = {
  "You Are": "you-are",
  "This Player Is": "this-player-is",
  "This Character Selected You": "selected-you",
} as const;

export function PlayerRevealScreen({
  reveal,
  seats,
  gameTokens,
  onClose,
}: {
  reveal: PlayerReveal | null;
  seats: Seat[];
  gameTokens: GameToken[];
  onClose: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <Modal
      open={reveal !== null}
      onOpenChange={(_, eventDetails) => eventDetails.cancel()}
      className="player-reveal-screen"
      backdropClassName={false}
      viewportClassName="player-reveal-viewport"
      initialFocus={titleRef}
    >
      {reveal && (
        <>
          <RevealContent
            reveal={reveal}
            seats={seats}
            gameTokens={gameTokens}
            titleRef={titleRef}
          />
          <SafeReturnButton onReturn={onClose} />
        </>
      )}
    </Modal>
  );
}

function RevealContent({
  reveal,
  seats,
  gameTokens,
  titleRef,
}: {
  reveal: PlayerReveal;
  seats: Seat[];
  gameTokens: GameToken[];
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const titleProps = {
    ref: titleRef,
    tabIndex: -1,
    className: "player-reveal-title",
  };

  if (reveal.type === "role") {
    const role = roleById.get(reveal.roleId);
    if (!role) return null;
    return (
      <main className="player-reveal-content is-role">
        <ModalTitle {...titleProps}>
          <InformationTokenIcon type={roleIcons[reveal.heading]} />
          {reveal.heading}
        </ModalTitle>
        <div className="player-reveal-primary-role">
          <CharacterToken
            role={role}
            size="fill"
            appearance="parchment"
            className="player-reveal-primary-token"
            priority
            imageSizes="190px"
          />
          <div className="player-reveal-role-copy">
            <h2>{role.name}</h2>
            <p className={cn("player-reveal-team", `team-${role.team}`)}>
              {teamLabel(role.team)}
            </p>
            <p className="player-reveal-ability">{role.ability}</p>
          </div>
        </div>
      </main>
    );
  }

  if (reveal.type === "alignment") {
    const good = reveal.alignment === "good";
    return (
      <main
        className={cn(
          "player-reveal-content is-alignment",
          good ? "is-good" : "is-evil",
        )}
      >
        <ModalTitle {...titleProps}>
          <InformationTokenIcon type={reveal.alignment} />
          You Are
        </ModalTitle>
        <strong>{good ? "Good" : "Evil"}</strong>
      </main>
    );
  }

  if (reveal.type === "question") {
    const isVoteQuestion = reveal.question === "Did You Vote Today?";
    return (
      <main className="player-reveal-content is-question">
        <ModalTitle {...titleProps}>
          <InformationTokenIcon
            type={isVoteQuestion ? "did-vote" : "did-nominate"}
          />
          {reveal.question}
        </ModalTitle>
        <p className="player-reveal-question-response">
          Nod for Yes <span aria-hidden="true">·</span> Shake Your Head for No
        </p>
      </main>
    );
  }

  if (
    reveal.type === "minion-information" ||
    reveal.type === "traveller-information"
  ) {
    const demon = seats.find(
      (seat) => seat.roleId && roleById.get(seat.roleId)?.team === "demon",
    );
    return (
      <main className="player-reveal-content is-group-information">
        <section className="player-reveal-information-section">
          <ModalTitle {...titleProps}>
            <InformationTokenIcon type="demon" />
            This Is the Demon
          </ModalTitle>
          <p className="player-reveal-player-name">
            {demon?.playerName ?? "No Demon Assigned"}
          </p>
          {reveal.type === "traveller-information" && (
            <p className="player-reveal-empty">
              You do not learn the Minions or Demon bluffs.
            </p>
          )}
        </section>
        {reveal.type === "minion-information" && (
          <section className="player-reveal-information-section">
            <h2 className="player-reveal-title">
              <InformationTokenIcon type="minions" />
              These Are the Minions
            </h2>
            <RevealMinions seats={seats} />
          </section>
        )}
      </main>
    );
  }

  const bluffTitle = (
    <>
      <InformationTokenIcon type="bluffs" />
      These Characters Are Not in Play
    </>
  );
  if (reveal.type === "demon-bluffs") {
    return (
      <main className="player-reveal-content is-bluffs">
        <ModalTitle {...titleProps}>{bluffTitle}</ModalTitle>
        <RevealBluffs gameTokens={gameTokens} />
      </main>
    );
  }

  return (
    <main className="player-reveal-content is-group-information">
      <section className="player-reveal-information-section">
        <ModalTitle {...titleProps}>
          <InformationTokenIcon type="minions" />
          Your Minions
        </ModalTitle>
        <RevealMinions seats={seats} />
      </section>
      <section className="player-reveal-information-section">
        <h2 className="player-reveal-title">{bluffTitle}</h2>
        <RevealBluffs gameTokens={gameTokens} />
      </section>
    </main>
  );
}

function RevealMinions({ seats }: { seats: Seat[] }) {
  const minions = seats.filter(
    (seat) => seat.roleId && roleById.get(seat.roleId)?.team === "minion",
  );
  return (
    <div className="player-reveal-player-list">
      {minions.length > 0 ? (
        minions.map((seat) => <strong key={seat.id}>{seat.playerName}</strong>)
      ) : (
        <span>No Minions Assigned</span>
      )}
    </div>
  );
}

function RevealBluffs({ gameTokens }: { gameTokens: GameToken[] }) {
  const roles = gameTokens
    .filter((token) => token.tokenType === "bluff" && token.roleId)
    .sort((a, b) => a.position - b.position)
    .flatMap((token) => {
      const role = token.roleId ? roleById.get(token.roleId) : null;
      return role ? [role] : [];
    });
  if (roles.length === 0) {
    return <p className="player-reveal-empty">No Demon Bluffs Set</p>;
  }

  return (
    <div className="player-reveal-role-list">
      {roles.map((role) => (
        <div key={role.id} className="player-reveal-role-item">
          <CharacterToken
            role={role}
            size="fill"
            appearance="parchment"
            className="player-reveal-role-token"
            priority
            imageSizes="150px"
          />
          <strong>{role.name}</strong>
        </div>
      ))}
    </div>
  );
}

function SafeReturnButton({ onReturn }: { onReturn: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const resetTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    },
    [],
  );

  function handleClick() {
    if (confirming) {
      onReturn();
      return;
    }

    setConfirming(true);
    resetTimer.current = window.setTimeout(() => {
      setConfirming(false);
      resetTimer.current = null;
    }, 2500);
  }

  return (
    <Button
      type="button"
      variant="secondary"
      className={cn("player-reveal-return", confirming && "is-confirming")}
      onClick={handleClick}
    >
      <Undo2 />
      {confirming ? "Tap Again to Show the Grimoire" : "Return to Grimoire"}
    </Button>
  );
}
