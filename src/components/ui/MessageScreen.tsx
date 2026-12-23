import type { ReactNode } from "react";

interface Props {
  title: string;
  message: string;
  children: ReactNode;
}

/** A page with nothing to show but a message and a way forward: errors and missing pages. */
export function MessageScreen({ title, message, children }: Props) {
  return (
    <div className="page-shell flex min-h-[75vh] flex-col items-center justify-center text-center">
      <h1 className="page-title">{title}</h1>
      <p className="mt-3 max-w-sm text-[0.9375rem] leading-relaxed text-muted">{message}</p>
      <div className="mt-6 flex w-full max-w-xs flex-col gap-2">{children}</div>
    </div>
  );
}
