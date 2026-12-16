import type { Metadata } from "next";
import { authStageData } from "@/features/auth/stage";
import { AuthStage } from "@/features/auth/components/auth-stage";
import { LoginPane, RegisterPane } from "@/features/auth/components/auth-panes";

export const metadata: Metadata = { title: "登录" };

/** Sign in. The same stage as /register: switching slides it to the other side in place. */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const d = await authStageData(await searchParams);
  return <AuthStage login={<LoginPane d={d} />} register={<RegisterPane d={d} />} signupOpen={d.signupOpen} />;
}
