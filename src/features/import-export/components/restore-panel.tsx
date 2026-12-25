"use client";

import { RadioCards } from "@/components/ui/choice";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClass } from "@/components/ui/button";
import { LIMITS } from "@/lib/validation/limits";
import type { RestoreCounts, RestorePreview, RestoreResult } from "../backup-service";
import type { DuplicateDecision } from "../csv";
import { mergeAdds } from "../merge-preview";

const LABELS: Record<keyof RestoreCounts, string> = {
  topics: "专题",
  tags: "标签",
  questions: "题目",
  knowledge_items: "知识点",
  question_tags: "题目标签",
  knowledge_tags: "知识标签",
  question_knowledge: "题目-知识关联",
  review_states: "复习状态",
  review_logs: "自评记录",
  review_reset_events: "重置记录",
  knowledge_review_states: "知识卡片状态",
  knowledge_review_logs: "知识卡片记录",
  study_plans: "学习计划",
  job_applications: "求职投递",
  job_rounds: "面试安排",
  resumes: "简历",
  resume_talks: "简历深挖",
  attachments: "附件",
  interview_sessions: "模拟面试",
  exams: "考试",
  exam_items: "考试题目",
  wrong_book: "错题本",
  question_notes: "题目笔记",
};

// Only questions and knowledge items are matched; the labels say so.
const DUPLICATE_LABEL: Record<DuplicateDecision, string> = {
  skip: "跳过重复的题目和知识点（保留现有内容与学习记录）",
  overwrite: "用备份覆盖重复的题目和知识点（保留现有学习记录）",
  keep_both: "重复的题目和知识点保留两份",
};

type Api<T> = { ok: true; data: T } | { ok: false; code: string; message: string; errors?: string[] };

async function post<T>(url: string, body: Blob, headers: Record<string, string> = {}): Promise<Api<T>> {
  try {
    const res = await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/octet-stream", ...headers } });
    return (await res.json()) as Api<T>;
  } catch {
    return { ok: false, code: "ERROR", message: "网络连接失败，没有写入任何数据。可以重试。" };
  }
}

function CountsGrid({ counts }: { counts: RestoreCounts }) {
  const keys = (Object.keys(LABELS) as (keyof RestoreCounts)[]).filter((k) => counts[k] > 0 || ["questions", "knowledge_items", "review_logs"].includes(k));
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4 lg:grid-cols-5">
      {keys.map((k) => (
        <div key={k} className="bg-surface px-4 py-3">
          <dt className="text-xs text-ink-3">{LABELS[k]}</dt>
          <dd className="tabular mt-0.5 text-lg font-semibold">{counts[k].toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Right above 确认合并: what will be added, per kind, with the current duplicate choice. */
function MergeSummary({ counts, matches, duplicates }: { counts: RestoreCounts; matches: { questions: number; knowledge: number }; duplicates: DuplicateDecision }) {
  const adds = mergeAdds(counts, matches, duplicates);
  const always = adds.filter((a) => a.always && a.n > 0);
  return (
    <section aria-labelledby="merge-adds" className="rounded-2xl border border-line bg-surface px-5 py-4">
      <h3 id="merge-adds" className="text-sm font-medium">
        确认后将新增
      </h3>
      <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        {adds.map((a) => (
          <li key={a.key} className="flex justify-between gap-3">
            <span className="text-ink-2">{a.label}</span>
            <span className="tabular font-medium">
              {a.n.toLocaleString()} {a.unit}
            </span>
          </li>
        ))}
      </ul>
      {always.length > 0 && (
        <p className="mt-3 text-xs text-ink-3">
          {always.map((a) => a.label).join("、")}不参与重复判断，无论上面怎么选都会各新增一份；同一个备份合并两次，它们会出现两份。
        </p>
      )}
    </section>
  );
}

export function RestorePanel({ accountEmpty }: { accountEmpty: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<{ blob: Blob; name: string; preview: RestorePreview; requestId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RestoreResult | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateDecision>("skip");

  async function onFile(f: File) {
    setError(null);
    if (f.size > LIMITS.backupArchiveMaxBytes) return setError("备份文件超过 600 MB。");
    setBusy(true);
    const res = await post<RestorePreview>("/api/backup/restore?mode=preview", f);
    setBusy(false);
    if (!res.ok) return setError(res.message);
    setFile({ blob: f, name: f.name, preview: res.data, requestId: crypto.randomUUID() });
  }

  async function commit() {
    if (!file) return;
    setBusy(true);
    setError(null);
    const restore = file.preview.accountEmpty ? "empty" : "merge";
    const res = await post<RestoreResult>(`/api/backup/restore?mode=commit&restore=${restore}&duplicates=${duplicates}`, file.blob, {
      "X-Request-Id": file.requestId,
    });
    setBusy(false);
    if (res.ok) {
      setDone(res.data);
      router.refresh();
    } else setError(res.message);
  }

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success" title={done.mode === "empty" ? "恢复完成，内容与关联已通过数量校验" : "合并完成，新增内容已通过校验"}>
          {done.mode === "empty"
            ? "复习时间与到期时间保持备份时的状态。"
            : `${done.merged.questions} 道题和 ${done.merged.knowledge} 条知识点与现有内容相同：${done.merged.overwritten ? `覆盖 ${done.merged.overwritten} 条，` : ""}${done.merged.skipped ? `跳过 ${done.merged.skipped} 条，` : ""}它们保留现有的学习记录。下面是新增的数量。`}
        </Alert>
        <CountsGrid counts={done.counts} />
        <Link href="/today" className={buttonClass("primary")}>
          回到今日
        </Link>
      </div>
    );
  }

  const p = file?.preview;
  return (
    <div className="space-y-4">
      {!accountEmpty && !file && (
        <Alert tone="info" title="当前账号已有内容">
          可以把备份合并进来：相同的题目（按 external_id 或题干）和同名知识点按你的选择跳过、覆盖或保留两份；专题、标签按名称合并；学习计划、模拟面试和考试总是新增一份。
        </Alert>
      )}
      {!file ? (
        <FileDrop
          accept=".zip,application/zip,.json,application/json"
          onFile={onFile}
          disabled={busy}
          hint="知拾导出的 ZIP 完整备份（含附件），或旧版 JSON 备份 · 上限 600 MB"
        />
      ) : (
        <>
          <div className="text-sm text-ink-2">
            {file.name}
            {p!.exportedAt && <span className="text-ink-3"> · 导出于 {new Date(p!.exportedAt).toLocaleString("zh-CN")}</span>}
          </div>
          {p!.errors.length > 0 ? (
            <Alert tone="error" title="备份校验未通过，不会写入任何数据">
              <ul className="list-disc space-y-0.5 pl-4">
                {p!.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </Alert>
          ) : (
            p!.counts && <CountsGrid counts={p!.counts} />
          )}
          {p!.warnings.map((w) => (
            <Alert key={w} tone="info">
              {w}
            </Alert>
          ))}
          {p!.ok && !p!.accountEmpty && (
            <fieldset className="rounded-2xl border border-line bg-surface p-5">
              <legend className="px-1 text-sm font-medium">重复的题目和知识点</legend>
              <p className="text-sm text-ink-3">
                备份中有 {p!.matches?.questions ?? 0} 道题、{p!.matches?.knowledge ?? 0} 条知识点与现有内容相同。这个选项只处理这些题目和知识点：
              </p>
              <div className="mt-3">
                <RadioCards
                  aria-label="重复项处理方式"
                  value={duplicates}
                  onChange={setDuplicates}
                  options={(Object.keys(DUPLICATE_LABEL) as DuplicateDecision[]).map((d) => ({ value: d, label: DUPLICATE_LABEL[d] }))}
                />
              </div>
            </fieldset>
          )}
          {p!.ok && !p!.accountEmpty && p!.counts && <MergeSummary counts={p!.counts} matches={p!.matches ?? { questions: 0, knowledge: 0 }} duplicates={duplicates} />}
          <div className="flex gap-2">
            <Button variant="primary" disabled={!p!.ok} loading={busy} onClick={commit}>
              {p!.accountEmpty ? "确认恢复" : "确认合并"}
            </Button>
            <Button variant="ghost" onClick={() => setFile(null)}>
              重新选择
            </Button>
          </div>
        </>
      )}
      {busy && !file && <p className="text-sm text-ink-3">正在校验…</p>}
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
