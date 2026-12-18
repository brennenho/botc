import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";

type PlayerNameInputProps = Pick<
  ComponentProps<"input">,
  | "aria-label"
  | "className"
  | "autoFocus"
  | "onFocus"
  | "onClick"
  | "onPointerDown"
> & {
  playerName: string;
  onRename: (name: string) => void;
  onFinish?: () => void;
};

export function PlayerNameInput({
  playerName,
  onRename,
  onFinish,
  ...props
}: PlayerNameInputProps) {
  return (
    <Input
      {...props}
      variant="inline"
      defaultValue={playerName}
      maxLength={40}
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
