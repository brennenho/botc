import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { GamePhase } from "@/lib/game-data/types";
import { nextPhase, phaseLabel, previousPhase } from "@/lib/game-phase";

export type PhaseControlsProps = {
  game: GamePhase;
  onChangePhase: (target: GamePhase) => void;
};

export function NightPhaseControls({
  game,
  onChangePhase,
}: PhaseControlsProps) {
  const previous = previousPhase(game);
  const next = nextPhase(game);

  return (
    <footer className="night-phase-footer">
      {previous && (
        <Button
          variant="quiet"
          onClick={(event) => {
            if (event.detail <= 1) onChangePhase(previous);
          }}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to {phaseLabel(previous)}
        </Button>
      )}
      <Button
        data-guide-target="game"
        onClick={(event) => {
          if (event.detail <= 1) onChangePhase(next);
        }}
      >
        Begin {phaseLabel(next)}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
    </footer>
  );
}
