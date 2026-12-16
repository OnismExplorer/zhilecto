"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { joinByInviteAction, subscribeAction } from "../actions";

export function JoinBankButton({ token, already }: { token: string; already: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (already)
    return (
      <Link href={`/banks/${already}`} className={buttonClass("primary")}>
        你已是成员，打开题库
      </Link>
    );
  return (
    <div>
      <Button
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            const res = await callAction(() => joinByInviteAction(token));
            if (res.ok) router.push(`/banks/${res.data.id}`);
            else setError(res.message);
          })
        }
      >
        加入并开始协作
      </Button>
      {error && <p className="mt-2 text-sm text-again">{error}</p>}
    </div>
  );
}

/** On the public page: subscribe through the share link (signed-in users). */
export function SubscribeShared({ token, signedIn, subscribed, bankId }: { token: string; signedIn: boolean; subscribed: boolean; bankId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!signedIn)
    return (
      <a href={`/login?next=/s/${token}`} className={buttonClass("primary")}>
        登录后订阅到我的题库
      </a>
    );
  if (subscribed)
    return (
      <Link href={`/banks/${bankId}`} className={buttonClass("secondary")}>
        已订阅，管理同步
      </Link>
    );
  return (
    <div>
      <Button
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            const res = await callAction(() => subscribeAction({ token }));
            if (res.ok) router.push(`/banks/${res.data.bankId}`);
            else setMsg(res.message);
          })
        }
      >
        订阅到我的题库
      </Button>
      {msg && <p className="mt-2 text-sm text-again">{msg}</p>}
    </div>
  );
}
