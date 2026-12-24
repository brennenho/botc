"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SelectProps<Value extends string> = Pick<
  BaseSelect.Root.Props<Value>,
  "name" | "value" | "defaultValue"
> & {
  label: string;
  options: readonly { value: Value; label: string }[];
  onValueChange?: (value: Value) => void;
  variant?: "secondary" | "quiet";
  className?: string;
};

export function Select<Value extends string>({
  label,
  options,
  onValueChange,
  variant = "secondary",
  className,
  ...props
}: SelectProps<Value>) {
  return (
    <BaseSelect.Root<Value>
      {...props}
      items={options}
      onValueChange={(value) => {
        if (value !== null) onValueChange?.(value);
      }}
    >
      <BaseSelect.Trigger
        aria-label={label}
        render={
          <Button
            variant={variant}
            className={cn("group/select justify-between px-3", className)}
          />
        }
      >
        <BaseSelect.Value />
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 transition-transform duration-(--motion-standard) ease-(--ease-out) group-aria-expanded/select:rotate-180"
        />
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner
          align="start"
          sideOffset={4}
          alignItemWithTrigger={false}
          className="z-[var(--layer-dialog)]"
        >
          <BaseSelect.Popup
            aria-label={label}
            className="max-h-[var(--available-height)] min-w-[var(--anchor-width)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--control-border)] bg-[var(--parchment-light)] p-1 text-[var(--ink)] shadow-[var(--shadow-popover)]"
          >
            {options.map((option) => (
              <BaseSelect.Item
                key={option.value}
                value={option.value}
                className="grid min-h-9 cursor-pointer grid-cols-[1fr_1rem] items-center gap-3 rounded-[var(--radius-control)] px-2.5 text-[13px] outline-none data-highlighted:bg-[var(--control-hover)] pointer-coarse:min-h-11"
              >
                <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                <BaseSelect.ItemIndicator>
                  <Check
                    aria-hidden="true"
                    className="size-4 text-[var(--oxblood)]"
                  />
                </BaseSelect.ItemIndicator>
              </BaseSelect.Item>
            ))}
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
