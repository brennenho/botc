import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { MAX_PLAYER_NAME_LENGTH } from "@/lib/game-data/constants";
import type { Seat } from "@/lib/game-data/types";

type PlayerNameInputProps = Pick<
  ComponentProps<"input">,
  | "aria-label"
  | "className"
  | "autoFocus"
  | "onFocus"
  | "onClick"
  | "onPointerDown"
> & {
  seat: Pick<Seat, "playerName" | "claimedByPlayer">;
  onRename: (name: string) => void;
  onFinish?: () => void;
};

export function PlayerNameInput({
  seat: { playerName, claimedByPlayer },
  onRename,
  onFinish,
  ...props
}: PlayerNameInputProps) {
  // A player can claim the seat without changing its displayed name.
  return (
    <Input
      key={`${claimedByPlayer}:${playerName}`}
      {...props}
      variant="inline"
      defaultValue={playerName}
      maxLength={MAX_PLAYER_NAME_LENGTH}
      onBlur={({ currentTarget }) => {
        const name = currentTarget.value.trim() || playerName;
        currentTarget.value = name;
        if (name !== playerName) onRename(name);
        onFinish?.();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        if (event.key === "Escape") event.currentTarget.value = playerName;
        event.currentTarget.blur();
      }}
    />
  );
}
