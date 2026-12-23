import { PageTransition } from "@/components/ui/effects";
import { LiveRefresh, OfflineBanner } from "@/components/shell/connectivity";
import { UserProvider } from "@/components/shell/user-context";
import { RewardLayer } from "@/features/rewards/components/reward-layer";
import { MaintenanceBanner } from "@/features/system/components/maintenance-banner";
import { requireActiveUser } from "@/lib/auth/session";

/** Focus mode (card review, quick read, mock interview): no main navigation, only exit and progress. */
export default async function FocusLayout({ children }: LayoutProps<"/">) {
  const user = await requireActiveUser();
  return (
    <UserProvider user={user}>
      <OfflineBanner />
      <LiveRefresh siteOnly />
      <RewardLayer />
      <div className="min-h-dvh bg-paper">
        <MaintenanceBanner userId={user.id} className="mx-3 mb-2 translate-y-2 sm:mx-auto sm:max-w-3xl" />
        <PageTransition>{children}</PageTransition>
      </div>
    </UserProvider>
  );
}
