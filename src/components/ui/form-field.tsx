import { useId, type ComponentProps } from "react";

import { Input } from "@/components/ui/input";

type FormFieldProps = ComponentProps<typeof Input> & {
  label: string;
  error?: string;
};

export function FormField({ label, error, ...props }: FormFieldProps) {
  const labelId = useId();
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
