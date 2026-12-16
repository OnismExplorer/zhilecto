"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { createBankAction, updateBankAction } from "../actions";

export function CreateBankForm({ bank }: { bank?: { id: string; name: string; description: string; version: number } }) {
  const router = useRouter();
  const [name, setName] = useState(bank?.name ?? "");
  const [description, setDescription] = useState(bank?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          if (bank) {
            const res = await callAction(() => updateBankAction(bank.id, bank.version, { name, description }));
            if (res.ok) router.refresh();
            else setError(res.message);
          } else {
            const res = await callAction(() => createBankAction({ name, description }));
            if (res.ok) router.push(`/banks/${res.data.id}`);
            else setError(res.message);
          }
        });
      }}
    >
      <Field label="名称" htmlFor="bank-name">
        <Input id="bank-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="例如：前端八股精选" />
      </Field>
      <Field label="简介（可选）" htmlFor="bank-desc">
        <Textarea id="bank-desc" rows={2} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" variant={bank ? "secondary" : "primary"} loading={pending}>
        {bank ? "保存名称与简介" : "创建"}
      </Button>
    </form>
  );
}
