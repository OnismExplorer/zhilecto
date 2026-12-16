"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { joinGroupAction } from "../actions";

/** `askName`: the account has no 昵称 yet; teammates would see 成员 N. */
export function JoinGroupButton({ token, askName = false }: { token: string; askName?: boolean }) {
  const [nickname, setNickname] = useState("");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      {askName && (
        <Field label="你在组里显示的昵称（可选）" htmlFor="join-nickname" hint="不填的话，队友看到的是「成员 N」。之后可以在设置里修改。">
          <Input id="join-nickname" value={nickname} maxLength={50} onChange={(e) => setNickname(e.target.value)} />
        </Field>
      )}
      <Button
        variant="primary"
        loading={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await callAction(() => joinGroupAction(token, nickname));
            if (res.ok) router.push(`/groups/${res.data.id}`);
            else setError(res.message);
          })
        }
      >
        加入小组
      </Button>
      {error && <p className="text-sm text-again">{error}</p>}
    </div>
  );
}
