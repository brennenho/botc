import { ArrowLeft, ArrowRight } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { GamePhase } from "@/lib/game-data/types";
import { nextPhase, phaseLabel, previousPhase } from "@/lib/game-phase";

export type PhaseControlsProps = {
  game: GamePhase;
  onChangePhase: (target: GamePhase) => void;
};

const phaseOptions = [
  { value: "night", label: "Night" },
  { value: "day", label: "Day" },
] as const;

export function NightPhaseControls({
  game,
  onChangePhase,
  showStartForm,
  onShowStartFormChange,
}: PhaseControlsProps & {
  showStartForm: boolean;
  onShowStartFormChange: (show: boolean) => void;
}) {
  const startId = useId();
  const previous = previousPhase(game);
  const next = nextPhase(game);
  const choosingStart = !previous && showStartForm;
  return (
    <footer className="night-phase-footer">
      {!previous && (
        <form
          id={startId}
          hidden={!choosingStart}
          className="night-start-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            onChangePhase({
              phase: data.get("phase") === "day" ? "day" : "night",
              dayNumber: Number(data.get("number")),
            });
            onShowStartFormChange(false);
          }}
        >
          <label>
            Phase
            <Select
              name="phase"
              label="Phase"
              defaultValue="night"
              options={phaseOptions}
            />
          </label>
          <label>
            Number
            <Input
              className="w-20"
              name="number"
              type="number"
              min="1"
              max="2147483646"
              required
              defaultValue="1"
            />
          </label>
        </form>
      )}
      <div className="night-phase-actions">
        {previous ? (
          <Button
            variant="quiet"
            onClick={(event) => {
              if (event.detail <= 1) onChangePhase(previous);
            }}
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to {phaseLabel(previous)}
          </Button>
        ) : (
          <Button
            variant="quiet"
            aria-expanded={choosingStart}
            aria-controls={startId}
            onClick={() => onShowStartFormChange(!choosingStart)}
          >
            {choosingStart ? "Cancel" : "Start mid-game"}
          </Button>
        )}
        {choosingStart ? (
          <Button form={startId} type="submit" data-guide-target="start">
            Start tracking
          </Button>
        ) : (
          <Button
            data-guide-target="game"
            onClick={(event) => {
              if (event.detail <= 1) onChangePhase(next);
            }}
          >
            Begin {phaseLabel(next)}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        )}
      </div>
    </footer>
  );
}
