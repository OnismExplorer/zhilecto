import { PageTransition } from "@/components/ui/effects";
import { OfflineBanner } from "@/components/shell/connectivity";
import { UserProvider } from "@/components/shell/user-context";
import { RewardLayer } from "@/features/rewards/components/reward-layer";
import { requireActiveUser } from "@/lib/auth/session";

/** Focus mode (card review, quick read, mock interview): no main navigation, only exit and progress. */
export default async function FocusLayout({ children }: LayoutProps<"/">) {
  const user = await requireActiveUser();
  return (
    <UserProvider user={user}>
      <OfflineBanner />
      <RewardLayer />
      <div className="min-h-dvh bg-paper">
        <PageTransition>{children}</PageTransition>
      </div>
    </UserProvider>
  );
}
