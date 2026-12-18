import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import { ArrowRight } from "lucide-react";

import { EntryActionPage } from "@/components/entry/entry-action-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { joinGame } from "@/lib/api";
import { toAppError } from "@/lib/app-error";
import { normalizeGameCode } from "@/lib/game-code";
import { notify } from "@/lib/notifications";
import { trackEvent } from "@/lib/observability/client";

const fullGameMessage =
  "This game has no open seats. Ask your storyteller before trying again.";

const unavailableInvitation = {
  title: "Invitation unavailable",
  message:
    "This game may have ended, or the invitation link is no longer valid.",
};

type JoinErrors = {
  code?: string;
  name?: string;
  form?: string;
  invitation?: { title: string; message: string };
};

export function JoinGameForm({
  active,
  initialJoinCode,
  invitationUnavailable,
  onBack,
}: {
  active: boolean;
  initialJoinCode: string;
  invitationUnavailable: boolean;
  onBack: () => void;
}) {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [playerName, setPlayerName] = useState("");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<JoinErrors>(
    invitationUnavailable ? { invitation: unavailableInvitation } : {},
  );

  // An invitation can receive input before React attaches its change handler.
  const readInitialName = useCallback((input: HTMLInputElement | null) => {
    if (input?.value) setPlayerName(input.value);
  }, []);

  if (!active) return null;

  const isInvitation = Boolean(initialJoinCode || invitationUnavailable);
  const codeError =
    joinCode.length === 6 ? undefined : "Enter a six-character game code.";
  const nameError = playerName.trim() ? undefined : "Enter your name.";
  const canJoin = !codeError && !nameError;

  function handleBack() {
    setErrors({});
    onBack();
  }

  function leaveInvitation() {
    if (!pending) router.push("/");
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setErrors({ code: codeError, name: nameError });
    if (!canJoin) return;

    setPending(true);
    try {
      const { snapshot, seatId } = await joinGame(joinCode, playerName);
      trackEvent("game_joined", { actor_role: "player" });
      router.push(`/game/${snapshot.game.joinCode}/player/${seatId}`);
    } catch (cause) {
      setPending(false);
      const error = toAppError(cause, "Unable to join game.");
      if (error.code === "not_found") {
        setErrors(
          isInvitation
            ? { invitation: unavailableInvitation }
            : { code: "Game not found. Check the code and try again." },
        );
      } else if (error.code === "no_open_seats") {
        setErrors(
          isInvitation
            ? {
                invitation: { title: "Game is full", message: fullGameMessage },
              }
            : { form: fullGameMessage },
        );
      } else {
        notify.appError(error);
      }
    }
  }

  return (
    <EntryActionPage
      onBack={isInvitation ? undefined : handleBack}
      pending={pending}
    >
      <section className="entry-step join-step" aria-labelledby="join-title">
        <header className="entry-step-heading">
          <p>{isInvitation ? "Invitation" : "Player"}</p>
          <h2 id="join-title">
            {errors.invitation?.title ??
              (isInvitation ? "You’re invited" : "Join a game")}
          </h2>
        </header>

        {errors.invitation ? (
          <div className="entry-invitation-status" aria-live="polite">
            <p>{errors.invitation.message}</p>
            <div className="entry-invitation-actions">
              <Button size="lg" onClick={leaveInvitation}>
                Back to game options
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        ) : (
          <>
            {isInvitation ? (
              <p className="entry-step-intro">
                Enter your name to join the game.
              </p>
            ) : null}

            <form onSubmit={handleJoin} className="entry-join-form">
              <label>
                <span>Game code</span>
                <Input
                  value={joinCode}
                  onChange={(event) => {
                    setErrors({ name: errors.name });
                    setJoinCode(
                      normalizeGameCode(event.target.value)
                        .replace(/[^A-HJ-NP-Z2-9]/g, "")
                        .slice(0, 6),
                    );
                  }}
                  onBlur={() =>
                    setErrors({
                      ...errors,
                      code: joinCode ? codeError : undefined,
                    })
                  }
                  placeholder="ABC123"
                  className="entry-code-input"
                  aria-invalid={errors.code ? true : undefined}
                  aria-describedby={errors.code ? "join-code-error" : undefined}
                  disabled={pending || isInvitation}
                  minLength={6}
                  maxLength={6}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoFocus={!isInvitation}
                />
                {errors.code ? (
                  <span id="join-code-error" className="entry-field-error">
                    {errors.code}
                  </span>
                ) : null}
              </label>
              <label>
                <span>Your name</span>
                <Input
                  ref={isInvitation ? readInitialName : undefined}
                  value={playerName}
                  onChange={(event) => {
                    setErrors({ code: errors.code });
                    setPlayerName(event.target.value);
                  }}
                  onBlur={() =>
                    setErrors({
                      ...errors,
                      name: playerName ? nameError : undefined,
                    })
                  }
                  placeholder="Player name"
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={
                    errors.name ? "player-name-error" : undefined
                  }
                  disabled={pending}
                  maxLength={40}
                  autoComplete="name"
                  autoFocus={isInvitation}
                />
                {errors.name ? (
                  <span id="player-name-error" className="entry-field-error">
                    {errors.name}
                  </span>
                ) : null}
              </label>
              {errors.form ? (
                <p className="entry-form-error" role="alert">
                  {errors.form}
                </p>
              ) : null}
              <Button
                type="submit"
                size="lg"
                pending={pending}
                disabled={!canJoin}
              >
                <span>Join game</span>
                <ArrowRight aria-hidden="true" />
              </Button>
            </form>

            {isInvitation ? (
              <button
                type="button"
                className="entry-secondary-action entry-use-different-code"
                onClick={leaveInvitation}
              >
                Use a different code
              </button>
            ) : null}
          </>
        )}
      </section>
    </EntryActionPage>
  );
}
