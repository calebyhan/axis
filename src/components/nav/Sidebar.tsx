"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_TABS } from "./tabs";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="app-sidebar fixed inset-y-0 left-0 z-40 w-56 border-r border-line bg-background px-3 py-8">
      <div className="px-3 text-xl font-bold tracking-tight">Axis</div>
      <nav aria-label="Primary" className="mt-7 flex flex-col gap-0.5">
        {NAV_TABS.map((tab) => {
          const active = pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[0.9375rem] font-medium transition-colors ${
                active ? "bg-fill text-white" : "text-muted hover:text-white"
              }`}
            >
              <span aria-hidden="true" className={`[&>svg]:size-5 ${active ? "text-accent" : ""}`}>{tab.icon(active)}</span>
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
