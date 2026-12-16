"use client";

import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ui/confirm";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/result";
import { deletePlanAction, setPlanStatusAction } from "../actions";
import { PlanForm } from "./plan-form";

type PlanLike = {
  id: string;
  name: string;
  targetRole: string;
  targetDate: string | null;
  dailyGoal: number;
  notes: string;
  status: "active" | "archived";
  version: number;
  topics: { id: string; name: string }[];
};

export function PlanEditor({ plan, topics }: { plan: PlanLike & { stats?: unknown }; topics: { id: string; name: string; questionCount: number }[] }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.message ?? "操作失败");
      else if (after) after();
      else router.refresh();
    });

  return (
    <section className="mt-10 border-t border-line pt-8">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setEditing((e) => !e)}>
          {editing ? "收起编辑" : "编辑计划"}
        </Button>
        <Button
          variant="ghost"
          loading={pending}
          onClick={() => run(() => callAction(() => setPlanStatusAction(plan.id, plan.status === "active" ? "archived" : "active")))}
        >
          {plan.status === "active" ? "归档" : "恢复"}
        </Button>
        <Button
          variant="danger"
          loading={pending}
          onClick={async () => {
            if (await confirm({ title: "删除这个计划？", description: "题目和学习记录不受影响。", confirmText: "删除", tone: "danger" }))
              run(() => callAction(() => deletePlanAction(plan.id)), () => router.push("/plans"));
          }}
        >
          删除
        </Button>
      </div>
      {error && (
        <Alert tone="error" className="mt-4">
          {error}
        </Alert>
      )}
      {editing && (
        <div className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <PlanForm
            topics={topics}
            planId={plan.id}
            version={plan.version}
            initial={{
              name: plan.name,
              targetRole: plan.targetRole,
              targetDate: plan.targetDate ?? "",
              dailyGoal: String(plan.dailyGoal),
              notes: plan.notes,
              topicIds: plan.topics.map((t) => t.id),
            }}
            onDone={() => setEditing(false)}
          />
        </div>
      )}
    </section>
  );
}
