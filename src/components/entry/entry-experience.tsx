"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BookOpen, ExternalLink, Users } from "lucide-react";

import { EntryActionPage } from "@/components/entry/entry-action-page";
import { InstallAppButton } from "@/components/entry/install-app-button";
import { JoinGameForm } from "@/components/entry/join-game-form";
import { StorytellerSetup } from "@/components/entry/storyteller-setup";
import { cn } from "@/lib/utils";

type EntryView = "cover" | "storytell" | "join";

function CharacterReferenceLink({ className }: { className?: string }) {
  return (
    <Link href="/tb" className={cn("entry-character-sheets", className)}>
      <span className="entry-character-copy">
        <strong>Character Reference</strong>
        <small>Scripts &amp; Travellers</small>
      </span>
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

export function EntryExperience({
  initialJoinCode = "",
  invitationUnavailable = false,
}: {
  initialJoinCode?: string;
  invitationUnavailable?: boolean;
}) {
  const [view, setView] = useState<EntryView>(
    initialJoinCode || invitationUnavailable ? "join" : "cover",
  );

  function showCover() {
    setView("cover");
  }

  return (
    <main className="entry-cover min-h-svh">
      <div className="entry-leather" aria-hidden="true" />
      <div className={cn("entry-book", view !== "cover" && "is-active")}>
        <section className="entry-page entry-page-intro">
          <div className="entry-page-inner">
            <div className="entry-intro-content">
              <header className="entry-brand">
                <h1 className="entry-wordmark">
                  <span>Blood on the</span>
                  <span>Clocktower</span>
                </h1>
                <p className="entry-tagline">
                  An unofficial shared digital grimoire.
                </p>
              </header>

              <CharacterReferenceLink className="entry-character-sheets-desktop" />
            </div>
          </div>
        </section>

        {view === "cover" && (
          <EntryActionPage>
            <section
              className="entry-threshold"
              aria-labelledby="entry-action-title"
            >
              <header className="entry-action-heading">
                <h2 id="entry-action-title">Enter the game</h2>
                <InstallAppButton />
              </header>

              <div className="entry-actions" aria-label="Choose game mode">
                <button
                  type="button"
                  className="entry-action"
                  onClick={() => setView("storytell")}
                >
                  <BookOpen aria-hidden="true" />
                  <span>
                    <strong>Storyteller</strong>
                    <small>Start and manage a new game</small>
                  </span>
                  <ArrowRight
                    className="entry-action-arrow"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  className="entry-action"
                  onClick={() => setView("join")}
                >
                  <Users aria-hidden="true" />
                  <span>
                    <strong>Player</strong>
                    <small>Join with your storyteller’s game code</small>
                  </span>
                  <ArrowRight
                    className="entry-action-arrow"
                    aria-hidden="true"
                  />
                </button>
              </div>

              <CharacterReferenceLink className="entry-character-sheets-mobile" />
            </section>
          </EntryActionPage>
        )}

        {/* Keep both drafts mounted when switching game modes. */}
        <StorytellerSetup active={view === "storytell"} onBack={showCover} />
        <JoinGameForm
          active={view === "join"}
          initialJoinCode={initialJoinCode}
          invitationUnavailable={invitationUnavailable}
          onBack={showCover}
        />

        <footer className="entry-community">
          <Image
            src="/assets/community/ccc-parchment.png"
            alt="Community Created Content"
            width={132}
            height={50}
            className="entry-ccc"
          />
          <p>
            An unofficial community project, not affiliated with The Pandemonium
            Institute. Blood on the Clocktower is a trademark of Steven Medway
            and The Pandemonium Institute.
          </p>
        </footer>

        <footer className="entry-project-footer">
          <p className="entry-project-credit">
            A project by{" "}
            <a
              className="entry-author-link"
              href="https://brennen.dev"
              target="_blank"
              rel="noreferrer"
            >
              Brennen Ho
            </a>
            .
          </p>
          <nav className="entry-project-links" aria-label="Project links">
            <a
              className="entry-project-github"
              href="https://github.com/brennenho/botc"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
              <ExternalLink aria-hidden="true" />
            </a>
            <span aria-hidden="true">·</span>
            <Link href="/instructions" className="entry-project-instructions">
              Instructions
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/privacy" className="entry-project-privacy">
              Privacy
            </Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
