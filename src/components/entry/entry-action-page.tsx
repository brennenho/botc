import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function EntryActionPage({
  children,
  onBack,
  pending = false,
  browsingScripts = false,
}: {
  children: ReactNode;
  onBack?: () => void;
  pending?: boolean;
  browsingScripts?: boolean;
}) {
  return (
    <section
      className={cn(
        "entry-page entry-page-action",
        browsingScripts && "is-browsing-scripts",
      )}
    >
      <div className="entry-page-inner">
        <div
          className="entry-action-stage"
          onKeyDown={(event) => {
            if (browsingScripts && event.key === "Escape") {
              event.preventDefault();
              onBack?.();
            }
          }}
        >
          {onBack && (
            <button
              type="button"
              className="entry-back"
              disabled={pending}
              onClick={onBack}
            >
              <ArrowLeft className="nav-arrow" aria-hidden="true" />
              {browsingScripts ? "Back to setup" : "Back to game options"}
            </button>
          )}
          {children}
        </div>
      </div>
    </section>
  );
}
