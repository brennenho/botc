import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const inputVariants = cva(
  "w-full text-[var(--control-text)] outline-none transition-[color,background-color,border-color,box-shadow] duration-150 placeholder:text-[var(--control-placeholder)]",
  {
    variants: {
      variant: {
        default:
          "h-10 rounded-[var(--radius-control)] border border-[var(--control-border)] bg-[var(--control-secondary-bg)] px-3 text-sm focus:border-[var(--focus-ring)] focus:bg-[var(--control-secondary-bg-hover)] focus:ring-2 focus:ring-[var(--focus-ring)]",
        inline:
          "h-6 rounded-none border-0 border-b border-b-transparent bg-transparent px-1 py-0 text-[13px] font-semibold leading-tight focus:border-b-[var(--grimoire-hardware-accent,var(--brass-dark))] focus:bg-[var(--control-inline-focus-bg)] focus:ring-0",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

type InputProps = React.ComponentProps<"input"> &
  VariantProps<typeof inputVariants>;

export function Input({ className, variant, ...props }: InputProps) {
  return (
    <input className={cn(inputVariants({ variant }), className)} {...props} />
  );
}

export function FormField({
  label,
  error,
  ...props
}: InputProps & { label: string; error?: string }) {
  const labelId = React.useId();
  const errorId = error ? `${labelId}-error` : undefined;
  const describedBy = [props["aria-describedby"], errorId]
    .filter(Boolean)
    .join(" ");

  return (
    <label>
      <span id={labelId}>{label}</span>
      <Input
        {...props}
        aria-labelledby={labelId}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy || undefined}
      />
      {error && (
        <span id={errorId} className="ui-field-error">
          {error}
        </span>
      )}
    </label>
  );
}

export { inputVariants };
