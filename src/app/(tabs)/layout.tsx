import { BottomTabBar } from "@/components/nav/BottomTabBar";
import { MobileTopFade } from "@/components/nav/MobileTopFade";
import { Sidebar } from "@/components/nav/Sidebar";
import { TabTransition } from "@/components/nav/TabTransition";
import { SessionProvider } from "@/context/SessionContext";
import { WorkoutSyncProvider } from "@/context/WorkoutSyncContext";
import { getAuthUser } from "@/lib/queries/profile";

export default async function TabsLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthUser();

  return (
    <SessionProvider>
      <WorkoutSyncProvider userId={user?.id ?? null}>
        <div className="min-h-screen bg-background">
          <Sidebar />
          <MobileTopFade />
          {/* Desktop: offset for sidebar. Mobile: offset for bottom nav */}
          <main className="app-main relative min-h-screen overflow-x-hidden">
            <TabTransition>{children}</TabTransition>
          </main>
          <BottomTabBar />
        </div>
      </WorkoutSyncProvider>
    </SessionProvider>
  );
}
