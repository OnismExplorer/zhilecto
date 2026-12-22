"use client";

import { BookOpenText, BookmarkPlus, ChevronDown, NotebookPen, Play, RotateCcw, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Segmented, ToggleChip } from "@/components/ui/choice";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { NumberField } from "@/components/ui/number-field";
import { MultiSelect } from "@/components/ui/multi-select";
import { useToast } from "@/components/ui/toast";
import { TypePicker } from "@/components/content/type-picker";
import { QUESTION_TYPES, type QuestionType } from "@/lib/question-types";
import { callAction } from "@/lib/result";
import { topicTree, type LabelColor } from "@/lib/taxonomy";
import { DIFFICULTY_LABEL } from "@/lib/validation/schemas";
import { deletePracticePresetAction, practicePoolAction, savePracticePresetAction } from "../actions";
import { DIFFICULTIES, PRACTICE_MAX, PRESETS_MAX, type PracticeConfig, type PracticePreset } from "../practice-config";
import { Tooltip } from "@/components/ui/tooltip";

const COUNTS = [5, 10, 20, 30, 50];

export type PracticeTopic = { id: string; name: string; parentId: string | null; questionCount: number };
export type PracticeTag = { id: string; name: string; color: LabelColor | null; questionCount: number };

/**
 * 自由练习: question types, topic (with its subtopics), tag, difficulty, starred / wrong-answer
 * book, count and order. The matching pool is counted on the server as the filters change;
 * setups can be saved under a name and applied with one tap.
 */
export function FreePractice({
  topics,
  tags,
  typeCounts,
  presets: initialPresets,
  types,
  setTypes,
  mobile,
  pending,
  onStart,
}: {
  topics: PracticeTopic[];
  tags: PracticeTag[];
  typeCounts: Partial<Record<QuestionType, number>>;
  presets: PracticePreset[];
  types: QuestionType[];
  setTypes: (t: QuestionType[]) => void;
  mobile: boolean;
  pending: boolean;
  onStart: (config: PracticeConfig) => void;
}) {
  const toast = useToast();
  const [count, setCount] = useState(10);
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number][]>([]);
  const [starred, setStarred] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [order, setOrder] = useState<"weak" | "random">("weak");
  const [recite, setRecite] = useState(false);
  const [presets, setPresets] = useState(initialPresets);
  const [saving, setSaving] = useState(false);
  const [pool, setPool] = useState<number | null>(null);
  // 难度, 收藏 / 错题本 and the order are tucked under 更多条件 until wanted (or set by a saved combination).
  const [moreOpen, setMoreOpen] = useState(false);
  const moreSet = [
    ...(difficulty.length && difficulty.length < 3 ? [difficulty.map((d) => DIFFICULTY_LABEL[d]).join("、")] : []),
    ...(starred ? ["只练收藏"] : []),
    ...(wrong ? ["只练错题本"] : []),
    ...(order === "random" ? ["随机"] : []),
  ];
  const more = moreOpen || moreSet.length > 0;
  const tree = useMemo(() => topicTree(topics), [topics]);
  // Subtopics count towards their parent's total.
  const totals = useMemo(() => {
    const m = new Map(tree.map((t) => [t.id, t.questionCount]));
    // Tree order lists children after their parent: walking it backwards rolls counts up.
    for (const t of [...tree].reverse()) if (t.parentId && m.has(t.parentId)) m.set(t.parentId, m.get(t.parentId)! + m.get(t.id)!);
    return m;
  }, [tree]);

  const config: PracticeConfig = {
    types: types.length === QUESTION_TYPES.length ? undefined : types,
    ...(topicIds.length ? { topicIds } : {}),
    ...(tagIds.length ? { tagIds } : {}),
    ...(difficulty.length && difficulty.length < 3 ? { difficulty } : {}),
    ...(starred ? { starred } : {}),
    ...(wrong ? { wrong } : {}),
    count,
    order,
    ...(recite ? { recite } : {}),
  };
  const key = JSON.stringify({ ...config, count: 0, order: "", recite: undefined });
  const seq = useRef(0);
  useEffect(() => {
    if (!types.length) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const { count: _c, order: _o, recite: _r, ...filters } = JSON.parse(key) as PracticeConfig;
      const res = await callAction(() => practicePoolAction(filters));
      if (n === seq.current) setPool(res.ok ? res.data : null);
    }, 250);
    return () => clearTimeout(t);
  }, [key, types.length]);
  const available = types.length ? pool : 0;

  function apply(p: PracticePreset) {
    const c = p.config;
    setTypes(c.types ?? [...QUESTION_TYPES]);
    setTopicIds((c.topicIds ?? []).filter((id) => topics.some((t) => t.id === id)));
    setTagIds((c.tagIds ?? []).filter((id) => tags.some((t) => t.id === id)));
    setDifficulty(c.difficulty ?? []);
    setStarred(!!c.starred);
    setWrong(!!c.wrong);
    setCount(c.count);
    setOrder(c.order);
    setRecite(!!c.recite);
    toast({ tone: "info", title: `已套用「${p.name}」` });
  }

  async function remove(p: PracticePreset) {
    const res = await callAction(() => deletePracticePresetAction(p.id));
    if (res.ok) setPresets(res.data);
    else toast({ tone: "error", title: res.message });
  }

  const scope = [
    topicIds.length > 0 && `${topicIds.map((id) => `「${tree.find((t) => t.id === id)?.name ?? ""}」`).join("")}${topicIds.length > 1 ? "任一专题" : ""}及子专题`,
    tagIds.length > 0 && `标签${tagIds.map((id) => `「${tags.find((t) => t.id === id)?.name ?? ""}」`).join("")}${tagIds.length > 1 ? "任一" : ""}`,
    difficulty.length && difficulty.length < 3 && difficulty.map((d) => DIFFICULTY_LABEL[d]).join(" / "),
    starred && "收藏",
    wrong && "错题本",
  ].filter(Boolean);

  return (
    <div className="mt-6 space-y-5">
      {presets.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-medium text-ink">常用组合</h3>
          <ul className="flex flex-wrap gap-2" aria-label="常用组合">
            {presets.map((p) => (
              <li key={p.id} className="group zl-press inline-flex h-9 items-center rounded-full border border-pine/25 bg-pine-soft/60 text-sm text-pine">
                <Tooltip content={`${p.config.count} 道 · ${p.config.order === "weak" ? "薄弱优先" : "随机"}`} touch={false}>
                  <button type="button" onClick={() => apply(p)} className="h-full rounded-l-full pr-1.5 pl-3.5 hover:underline">
                    {p.name}
                  </button>
                </Tooltip>
                <button type="button" onClick={() => void remove(p)} aria-label={`删除组合「${p.name}」`} className="mr-1 flex size-7 items-center justify-center rounded-full opacity-60 hover:bg-again-soft hover:text-again hover:opacity-100">
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <TypePicker value={types} onChange={setTypes} mobile={mobile} counts={typeCounts} legend="题型" />

      <div className="grid gap-5 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium text-ink">
            本组最多 <span className="font-normal text-ink-3">（道）</span>
          </legend>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented aria-label="本组最多" size="sm" value={COUNTS.includes(count) ? String(count) : ""} onChange={(v) => setCount(Number(v))} options={COUNTS.map((n) => ({ value: String(n), label: `${n}` }))} />
            <div className="w-44">
              <NumberField aria-label="自定义题量" min={1} max={PRACTICE_MAX} value={count} onChange={(n) => setCount(Math.max(1, Math.min(PRACTICE_MAX, n)))} suffix="道" />
            </div>
          </div>
        </fieldset>
        <div>
          <label htmlFor="practice-topic" className="mb-2.5 block text-sm font-medium text-ink">
            专题
          </label>
          <MultiSelect
            id="practice-topic"
            aria-label="专题"
            unit="个专题"
            placeholder="全部专题"
            values={topicIds}
            onChange={setTopicIds}
            options={tree.filter((t) => (totals.get(t.id) ?? 0) > 0).map((t) => ({ value: t.id, label: t.name, depth: t.depth, hint: totals.get(t.id) }))}
          />
        </div>
        <div>
          <label htmlFor="practice-tag" className="mb-2.5 block text-sm font-medium text-ink">
            标签
          </label>
          <MultiSelect
            id="practice-tag"
            aria-label="标签"
            unit="个标签"
            placeholder="不限标签"
            values={tagIds}
            onChange={setTagIds}
            options={tags.filter((t) => t.questionCount > 0).map((t) => ({ value: t.id, label: t.name, hint: t.questionCount }))}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ToggleChip pressed={recite} onChange={setRecite} icon={<BookOpenText aria-hidden="true" />}>
          背题模式
        </ToggleChip>
        <button
          type="button"
          aria-expanded={more}
          aria-controls="practice-more"
          disabled={moreSet.length > 0}
          onClick={() => setMoreOpen(!moreOpen)}
          className="zl-press ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-ink-2 hover:bg-wash-2 hover:text-ink disabled:cursor-default disabled:hover:bg-transparent"
        >
          更多条件
          {/* The chosen conditions are their own controls (below); here only a reminder. */}
          <span className="text-xs text-ink-3" aria-hidden="true">
            {moreSet.length ? moreSet.join(" · ") : "难度、收藏、错题本、顺序"}
          </span>
          <ChevronDown className={`size-4 transition-transform motion-reduce:transition-none ${more ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>
      {more && (
        <div id="practice-more" className="grid gap-5 rounded-2xl border border-line bg-wash-1/50 p-4 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium text-ink">难度</legend>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="难度">
            {DIFFICULTIES.map((d) => {
              const on = difficulty.includes(d);
              return (
                <ToggleChip key={d} tone="solid" pressed={on} onChange={() => setDifficulty(on ? difficulty.filter((x) => x !== d) : [...difficulty, d])}>
                  {DIFFICULTY_LABEL[d]}
                </ToggleChip>
              );
            })}
            <span className="self-center pl-1 text-xs text-ink-3">{difficulty.length === 0 || difficulty.length === 3 ? "不限" : ""}</span>
          </div>
        </fieldset>
          <div className="flex flex-wrap gap-2 self-end" role="group" aria-label="范围">
            <ToggleChip pressed={starred} onChange={setStarred} tone="hard" icon={<Star className={starred ? "fill-current" : undefined} aria-hidden="true" />}>
              只练收藏
            </ToggleChip>
            <ToggleChip pressed={wrong} onChange={setWrong} tone="again" icon={<NotebookPen aria-hidden="true" />}>
              只练错题本
            </ToggleChip>
          </div>
        <fieldset>
          <legend className="mb-2.5 text-sm font-medium text-ink">出题顺序</legend>
          <Segmented
            aria-label="出题顺序"
            size="sm"
            value={order}
            onChange={setOrder}
            options={[
              { value: "weak", label: "薄弱优先", hint: "到期 → 不会 → 新题 → 模糊" },
              { value: "random", label: "随机" },
            ]}
          />
        </fieldset>
        </div>
      )}
      {recite && <p className="-mt-2 text-xs text-ink-3">直接显示题目和答案，看完按掌握程度标记（同样计入复习安排），适合考前快速过一遍。</p>}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-end">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <Button variant="ghost" onClick={() => setSaving(true)} disabled={!types.length}>
            <BookmarkPlus className="size-4" aria-hidden="true" />
            保存组合
          </Button>
          <Button variant="primary" size="lg" loading={pending} disabled={!types.length || available === 0} onClick={() => onStart(config)} className="w-full sm:w-auto sm:min-w-44">
            {!pending && (order === "random" ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4 fill-current" aria-hidden="true" />)}
            {recite ? "开始背题" : "开始练习"} · {available === null ? count : Math.min(count, available)} 道
          </Button>
        </div>
      </div>
      <p className="text-meta text-ink-3" aria-live="polite">
        从所选题型{scope.length ? `（${scope.join("、")}）` : ""}中最多抽 {count} 道，
        {available === null ? "正在统计可选范围…" : available === 0 ? "没有符合条件的题目，放宽一些条件试试，" : `可选范围 ${available} 道，`}
        不受到期和每日新题上限限制，作答结果同样计入复习安排；单选、判断点选即提交，客观题按结果自动记录掌握程度
      </p>

      <SavePresetDialog
        open={saving}
        onClose={() => setSaving(false)}
        names={presets.map((p) => p.name)}
        full={presets.length >= PRESETS_MAX}
        onSave={async (name) => {
          const res = await callAction(() => savePracticePresetAction(name, config));
          if (!res.ok) return res.message;
          setPresets(res.data);
          setSaving(false);
          toast({ tone: "success", title: `已保存组合「${name}」` });
          return null;
        }}
      />
    </div>
  );
}

function SavePresetDialog({ open, onClose, names, full, onSave }: { open: boolean; onClose: () => void; names: string[]; full: boolean; onSave: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const replaces = names.some((n) => n.toLowerCase() === name.trim().toLowerCase());
  async function save() {
    if (!name.trim()) return;
    setBusy(true);
    setError(await onSave(name.trim()));
    setBusy(false);
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title="保存练习组合"
      description="把当前的题型、范围、题量和顺序存下来，下次在「常用组合」里一键套用。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim() || (full && !replaces)} onClick={() => void save()}>
            {replaces ? "覆盖保存" : "保存"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field
          label="名称"
          htmlFor="preset-name"
          hint={replaces ? "已有同名组合，保存会覆盖它。" : full ? `最多 ${PRESETS_MAX} 个组合，请先删除不用的。` : "例如：睡前错题 10 道、React 困难题"}
          error={error ?? undefined}
        >
          <Input id="preset-name" value={name} maxLength={30} autoFocus onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}
