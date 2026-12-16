import type { Metadata } from "next";
import { authStageData } from "@/features/auth/stage";
import { AuthStage } from "@/features/auth/components/auth-stage";
import { LoginPane, RegisterPane } from "@/features/auth/components/auth-panes";

export const metadata: Metadata = { title: "注册" };

/**
 * Email sign-up: open while an administrator has made the site a public system, or for the holder
 * of an invite link. The same stage as /login, shown from its other side.
 */
export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const d = await authStageData(await searchParams);
  return <AuthStage login={<LoginPane d={d} />} register={<RegisterPane d={d} />} signupOpen={d.signupOpen} />;
}
