import { Megaphone, ThumbsDown, ThumbsUp, Vote } from "lucide-react";

const lucideIcons = {
  "did-vote": Vote,
  "did-nominate": Megaphone,
  good: ThumbsUp,
  evil: ThumbsDown,
};

type TokenType =
  | "you-are"
  | "this-player-is"
  | "selected-you"
  | "demon"
  | "minions"
  | "bluffs"
  | keyof typeof lucideIcons;

function isLucideToken(type: TokenType): type is keyof typeof lucideIcons {
  return Object.hasOwn(lucideIcons, type);
}

export function InformationTokenIcon({ type }: { type: TokenType }) {
  if (isLucideToken(type)) {
    const Icon = lucideIcons[type];
    return <Icon aria-hidden="true" />;
  }

  return (
    <span
      aria-hidden="true"
      className="information-token-icon"
      style={{ maskImage: `url(/assets/information-tokens/${type}.webp)` }}
    />
  );
}
