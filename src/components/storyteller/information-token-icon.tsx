import { Megaphone, ThumbsDown, ThumbsUp, Vote } from "lucide-react";

const icons = {
  "you-are": "you-are",
  "this-player-is": "this-player-is",
  "selected-you": "selected-you",
  demon: "this-is-the-demon",
  minions: "these-are-your-minions",
  bluffs: "bluffs",
  "did-vote": Vote,
  "did-nominate": Megaphone,
  good: ThumbsUp,
  evil: ThumbsDown,
};

export function InformationTokenIcon({ type }: { type: keyof typeof icons }) {
  const Icon = icons[type];
  if (typeof Icon !== "string") return <Icon aria-hidden="true" />;

  return (
    <span
      aria-hidden="true"
      className="information-token-icon"
      style={{ maskImage: `url(/assets/information-tokens/${Icon}.webp)` }}
    />
  );
}
