import Image from "next/image";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Library,
  Minus,
  Plus,
  TriangleAlert,
  Users,
} from "lucide-react";

import { CharacterSheet } from "@/components/character-sheet/character-sheet";
import {
  CustomScriptPicker,
  customScriptsLabel,
} from "@/components/entry/custom-script-picker";
import { EntryActionPage } from "@/components/entry/entry-action-page";
import { isTeensyvillePreset } from "@/components/entry/script-presets";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { createGame } from "@/lib/api";
import { toAppError } from "@/lib/app-error";
import { editions, type GameScript } from "@/lib/game-data";
import { MAX_PLAYERS, MIN_STARTING_PLAYERS } from "@/lib/game-data/constants";
import { notify } from "@/lib/notifications";
import { trackEvent } from "@/lib/observability/client";
import { offerStorytellerGuide } from "@/lib/storyteller-guide";
import { cn } from "@/lib/utils";

export function StorytellerSetup({
  active,
  onBack,
}: {
  active: boolean;
  onBack: () => void;
}) {
  const router = useRouter();
  const [edition, setEdition] = useState<GameScript>("tb");
  const [playerCount, setPlayerCount] = useState(7);
  const [pending, setPending] = useState(false);
  const [browsingScripts, setBrowsingScripts] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const customScriptButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!browsingScripts) customScriptButton.current?.focus();
  }, [browsingScripts]);

  if (!active) return null;

  const customScript = typeof edition === "object" ? edition : undefined;
  if (browsingScripts) {
    return (
      <EntryActionPage browsingScripts onBack={() => setBrowsingScripts(false)}>
        <CustomScriptPicker
          selected={customScript}
          onSelect={(script, preview = false) => {
            setEdition(script);
            setPreviewOpen(preview);
            setBrowsingScripts(false);
          }}
        />
      </EntryActionPage>
    );
  }

  const showPlayerHint =
    isTeensyvillePreset(customScript) && (playerCount < 5 || playerCount > 6);

  async function handleCreate() {
    if (pending) return;
    setPending(true);
    try {
      const { snapshot } = await createGame(edition, playerCount);
      trackEvent("game_created", {
        actor_role: "storyteller",
        edition: typeof edition === "string" ? edition : "custom",
        player_count: playerCount,
      });
      offerStorytellerGuide(snapshot.game.joinCode);
      router.push(`/game/${snapshot.game.joinCode}/storyteller`);
    } catch (cause) {
      setPending(false);
      notify.appError(toAppError(cause, "Unable to create game."));
    }
  }

  return (
    <EntryActionPage onBack={onBack} pending={pending}>
      <section
        className="entry-step edition-step"
        aria-labelledby="edition-title"
      >
        <header className="entry-step-heading">
          <p>Start a new game</p>
          <h2 id="edition-title">Choose a script</h2>
        </header>

        <div className="entry-editions">
          {editions.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={pending}
              aria-pressed={edition === item.id}
              onClick={() => setEdition(item.id)}
              className={cn(
                "entry-edition",
                edition === item.id && "is-selected",
              )}
            >
              <span className="entry-edition-art">
                <Image
                  src={item.logoPath}
                  alt=""
                  fill
                  priority
                  sizes="(max-width: 720px) 28vw, 150px"
                />
              </span>
              <strong>{item.name}</strong>
            </button>
          ))}
        </div>

        <div className="entry-custom-option">
          {customScript && (
            <div className="entry-script-selection">
              <div className="min-w-0" role="status">
                <strong className="block break-words">
                  {customScript.name}
                </strong>
                <span className="text-xs text-black/65">
                  {customScript.author && `${customScript.author} · `}
                  {customScript.roleIds.length} characters
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="quiet"
                aria-haspopup="dialog"
                disabled={pending}
                onClick={() => setPreviewOpen(true)}
              >
                <BookOpen aria-hidden="true" size={14} />
                Preview sheet
              </Button>
              <Sheet
                title="Script preview"
                open={previewOpen}
                onOpenChange={setPreviewOpen}
              >
                <CharacterSheet
                  sheetId={customScript}
                  className="min-h-0 flex-1 overflow-y-auto"
                  tabIndex={0}
                />
              </Sheet>
            </div>
          )}
          <Button
            ref={customScriptButton}
            type="button"
            size="lg"
            variant="tinted"
            className="w-full"
            disabled={pending}
            onClick={() => setBrowsingScripts(true)}
          >
            <Library aria-hidden="true" size={16} />
            {customScriptsLabel}
            <ArrowRight aria-hidden="true" size={14} />
          </Button>
        </div>
        <div className="entry-step-action">
          <div className="entry-player-count">
            <span className="entry-player-count-label">
              <Users aria-hidden="true" />
              Players
            </span>
            <div className="entry-player-stepper">
              <IconButton
                label="Remove a Player"
                size="sm"
                variant="quiet"
                disabled={pending || playerCount <= MIN_STARTING_PLAYERS}
                onClick={() =>
                  setPlayerCount((count) =>
                    Math.max(MIN_STARTING_PLAYERS, count - 1),
                  )
                }
              >
                <Minus aria-hidden="true" />
              </IconButton>
              <Input
                type="number"
                min={MIN_STARTING_PLAYERS}
                max={MAX_PLAYERS}
                inputMode="numeric"
                aria-label="Player Count"
                aria-describedby={
                  showPlayerHint ? "teensyville-count" : undefined
                }
                className="entry-player-count-input"
                value={playerCount}
                disabled={pending}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  const count = event.currentTarget.valueAsNumber;
                  if (Number.isNaN(count)) return;
                  setPlayerCount(Math.round(count));
                }}
                onBlur={() =>
                  setPlayerCount((count) =>
                    Math.min(
                      MAX_PLAYERS,
                      Math.max(MIN_STARTING_PLAYERS, count),
                    ),
                  )
                }
              />
              <IconButton
                label="Add a Player"
                size="sm"
                variant="quiet"
                disabled={pending || playerCount >= MAX_PLAYERS}
                onClick={() =>
                  setPlayerCount((count) => Math.min(MAX_PLAYERS, count + 1))
                }
              >
                <Plus aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          {showPlayerHint && (
            <p
              id="teensyville-count"
              className="entry-player-warning"
              role="status"
            >
              <TriangleAlert aria-hidden="true" size={16} />
              <span>
                This preset is designed for <strong>5–6 players</strong>.
              </span>
            </p>
          )}
          <Button
            size="lg"
            className="entry-open-button"
            onClick={handleCreate}
            pending={pending}
            disabled={
              playerCount < MIN_STARTING_PLAYERS || playerCount > MAX_PLAYERS
            }
          >
            <span>Open grimoire</span>
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      </section>
    </EntryActionPage>
  );
}
