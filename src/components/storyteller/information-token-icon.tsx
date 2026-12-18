import {
  BookOpenText,
  Crown,
  Megaphone,
  Pointer,
  ThumbsDown,
  ThumbsUp,
  UserRoundCheck,
  UserRoundSearch,
  UsersRound,
  Vote,
} from "lucide-react";

import { cn } from "@/lib/utils";

const gestureIcons = {
  "you-are": Pointer,
  "this-player-is": UserRoundSearch,
  "selected-you": UserRoundCheck,
  "did-vote": Vote,
  "did-nominate": Megaphone,
  demon: Crown,
  minions: UsersRound,
  bluffs: BookOpenText,
  good: ThumbsUp,
  evil: ThumbsDown,
};

export function InformationTokenIcon({
  type,
  className,
}: {
  type: keyof typeof gestureIcons;
  className?: string;
}) {
  const Icon = gestureIcons[type];

  return (
    <Icon
      aria-hidden="true"
      className={cn(
        "information-token-icon",
        type === "you-are" && "is-you-are",
        className,
      )}
    />
  );
}
