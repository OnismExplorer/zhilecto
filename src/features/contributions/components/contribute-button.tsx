"use client";

import { Send } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/field";
import { callAction } from "@/lib/result";
import { contributeAction } from "../actions";

/** 投稿到官方题库: offers this question (as it is now) to one of the official banks for review. */
export function ContributeButton({ questionId, banks }: { questionId: string; banks: { id: string; name: string; category: string }[] }) {
  const [open, setOpen] = useState(false);
  const [bankId, setBankId] = useState(banks[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!banks.length) return null;
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <Send className="size-4" aria-hidden="true" />
        投稿到官方题库
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setDone(false);
          setError(null);
        }}
        title="投稿到官方题库"
        description="管理员审核通过后，这道题会进入官方题库，让更多人练到，并注明由你贡献；你会获得积分。投稿的是题目此刻的内容。"
        footer={
          done ? (
            <Link href="/contributions" className="text-sm text-pine hover:underline">
              查看我的投稿
            </Link>
          ) : (
            <Button
              variant="primary"
              loading={pending}
              disabled={!bankId}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await callAction(() => contributeAction({ questionId, bankId, note }));
                  if (res.ok) setDone(true);
                  else setError(res.message);
                })
              }
            >
              提交投稿
            </Button>
          )
        }
      >
        {done ? (
          <Alert tone="success" title="已提交，等待审核">
            审核结果会出现在「我的投稿」里；被收录后积分会自动到账。
          </Alert>
        ) : (
          <div className="space-y-4 py-1">
            <Field label="投稿到" htmlFor="contribute-bank">
              <Select id="contribute-bank" value={bankId} onChange={(e) => setBankId(e.target.value)}>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.category ? `${b.category} · ` : ""}
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="给审核者的话（可选）" htmlFor="contribute-note" hint="例如题目来源、为什么值得收录">
              <Textarea id="contribute-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
          </div>
        )}
      </Dialog>
    </>
  );
}
