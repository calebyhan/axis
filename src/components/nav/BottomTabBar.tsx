"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_TABS } from "./tabs";

export function BottomTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="app-bottom-tab-bar fixed bottom-0 left-0 right-0 z-40 border-t border-line"
      style={{
        background: "rgba(12, 12, 12, 0.82)",
        backdropFilter: "blur(20px) saturate(160%)",
        WebkitBackdropFilter: "blur(20px) saturate(160%)",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <div className="flex items-stretch p-1" style={{ paddingLeft: "max(0.25rem, env(safe-area-inset-left, 0px))", paddingRight: "max(0.25rem, env(safe-area-inset-right, 0px))" }}>
        {NAV_TABS.map((tab) => {
          const active = pathname.startsWith(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[3.625rem] flex-1 flex-col items-center justify-center gap-1 transition-colors ${
                active ? "text-accent" : "text-muted"
              }`}
            >
              <span aria-hidden="true">{tab.icon(active)}</span>
              <span className="text-[0.6875rem] font-medium leading-none">{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
