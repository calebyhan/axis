import type { ReactNode } from "react";

interface Props {
  titleId: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Omit when the only way out is an action in the body. */
  onClose?: () => void;
  closeLabel?: string;
  closeIcon?: "close" | "back";
  actions?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
}

/**
 * Full screen on phones, a centered panel on desktop. The panel is `relative`, so anything
 * layered over it should be `absolute` to stay inside it on desktop.
 */
export function Sheet({ titleId, title, subtitle, onClose, closeLabel = "Close", closeIcon = "close", actions, size = "md", children }: Props) {
  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none flex-col border-0 bg-background p-0 lg:items-center lg:justify-center lg:bg-black/70 lg:p-6"
    >
      <div
        className={`relative flex h-full w-full flex-col lg:h-auto lg:max-h-[88vh] lg:overflow-hidden lg:rounded-3xl lg:bg-background lg:ring-1 lg:ring-line ${
          size === "lg" ? "lg:min-h-[36rem] lg:max-w-2xl" : "lg:max-w-lg"
        }`}
      >
        <div
          className="flex items-center gap-3 border-b border-line px-4 pb-3"
          style={{ paddingTop: "max(0.75rem, calc(env(safe-area-inset-top, 0px) + 0.5rem))" }}
        >
          {onClose && (
            <button type="button" onClick={onClose} aria-label={closeLabel} className="icon-btn">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="size-4">
                <path d={closeIcon === "back" ? "M15 18l-6-6 6-6" : "M18 6L6 18M6 6l12 12"} />
              </svg>
            </button>
          )}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate text-[1.0625rem] font-semibold">{title}</h2>
            {subtitle}
          </div>
          {actions}
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** The scrolling body of a `Sheet`. */
export function SheetBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex-1 overflow-y-auto overflow-x-hidden px-4 py-5 pb-nav lg:pb-6 ${className}`}>{children}</div>;
}
