"use client";

import { Camera, ImagePlus, ScanText, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileDrop } from "@/components/forms/file-drop";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/choice";
import { SuggestInput } from "@/components/ui/combobox";
import { Field } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { SCAN_LIMITS, type ScanMode } from "@/lib/scan";
import { DraftCard, type InboxDraft } from "./draft-inbox";

type Picture = { id: number; url: string; blob: Blob };

/** Upright, at most `side` pixels, as JPEG: sharp enough to read, small enough to send from a phone. */
async function prepare(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, SCAN_LIMITS.side / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("empty"))), "image/jpeg", 0.86));
}

export function ScanQuestions({ topics }: { topics: string[] }) {
  const toast = useToast();
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [mode, setMode] = useState<ScanMode>("copy");
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<InboxDraft | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const album = useRef<HTMLInputElement>(null);
  const next = useRef(0);
  const results = useRef<HTMLDivElement>(null);

  const add = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (!images.length) return setError(files.some((f) => /\.pdf$/i.test(f.name)) ? "PDF 请用「导入 → PDF / Word / 网页」；扫描件先截图或拍照。" : "请选择图片。");
    setError(null);
    setDraft(null);
    for (const f of images) {
      try {
        const blob = await prepare(f);
        const picture = { id: next.current++, url: URL.createObjectURL(blob), blob };
        setPictures((list) => {
          if (list.length < SCAN_LIMITS.images) return [...list, picture];
          setError(`一次最多 ${SCAN_LIMITS.images} 张，多出的没有加入。`);
          return list;
        });
      } catch {
        setError(`「${f.name}」读不了，请换成 JPEG 或 PNG。`);
      }
    }
  }, []);

  // A screenshot can be pasted straight in.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      void add(files);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [add]);

  const remove = (id: number) => {
    setPictures((list) => list.filter((p) => p.id !== id));
    const gone = pictures.find((p) => p.id === id);
    if (gone) URL.revokeObjectURL(gone.url);
  };
  const reset = () => {
    pictures.forEach((p) => URL.revokeObjectURL(p.url));
    setPictures([]);
    setDraft(null);
  };

  async function recognise() {
    setBusy(true);
    setError(null);
    const body = new FormData();
    pictures.forEach((p) => body.append("image", p.blob, "photo.jpg"));
    body.set("topic", topic);
    body.set("mode", mode);
    const res = await fetch("/api/ai/scan", { method: "POST", body }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { data?: InboxDraft; message?: string } | null;
    setBusy(false);
    if (!json?.data) return setError(json?.message ?? "网络连接失败，请检查网络后重试。");
    setDraft(json.data);
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }

  const picker = (ref: typeof camera, label: string, capture: boolean) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      multiple={!capture}
      {...(capture ? { capture: "environment" as const } : {})}
      className="sr-only"
      tabIndex={-1}
      aria-label={label}
      onChange={(e) => {
        void add([...(e.target.files ?? [])]);
        e.target.value = "";
      }}
    />
  );

  return (
    <div className={draft ? "grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]" : "max-w-3xl"}>
      <div className="min-w-0 space-y-5">
        {picker(camera, "拍照", true)}
        {pictures.length === 0 ? (
          <FileDrop accept="image/*" multiple onFiles={(f) => void add(f)} label="选择图片" icon={<ScanText className="size-5" aria-hidden="true" />} hint={`一次最多 ${SCAN_LIMITS.images} 张 · 也可以直接粘贴截图`}>
            <Button variant="primary" className="mt-3 pointer-fine:hidden" onClick={() => camera.current?.click()}>
              <Camera className="size-4" aria-hidden="true" />
              拍照
            </Button>
          </FileDrop>
        ) : (
          <>
            {picker(album, "再加图片", false)}
            <ul className={draft ? "grid gap-3" : "grid grid-cols-2 gap-3 sm:grid-cols-3"}>
              {pictures.map((p, i) => (
                <li key={p.id} className="relative animate-reveal overflow-hidden rounded-2xl border border-line bg-surface">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={`第 ${i + 1} 张`} className={draft ? "w-full" : "aspect-[3/4] w-full object-cover object-top"} />
                  <span className="tabular absolute top-2 left-2 flex size-6 items-center justify-center rounded-full bg-[rgb(12_20_16/0.6)] text-xs font-medium text-white">{i + 1}</span>
                  {!busy && !draft && (
                    <button type="button" onClick={() => remove(p.id)} aria-label={`移除第 ${i + 1} 张`} className="zl-press zl-hit absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-[rgb(12_20_16/0.6)] text-white">
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
              {!draft && !busy && pictures.length < SCAN_LIMITS.images && (
                <li className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong p-3 max-sm:min-h-40">
                  <Button variant="ghost" size="sm" className="pointer-fine:hidden" onClick={() => camera.current?.click()}>
                    <Camera className="size-4" aria-hidden="true" />
                    再拍一张
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => album.current?.click()}>
                    <ImagePlus className="size-4" aria-hidden="true" />
                    再加图片
                  </Button>
                </li>
              )}
            </ul>
          </>
        )}
        {!draft && (
          <>
            <Field label="图片里是" htmlFor="scan-mode" hint={mode === "copy" ? "按原文录入题干、选项和答案；没有答案的由 AI 补充并注明" : "读懂后出题，只考图片里讲到的内容"}>
              <Segmented id="scan-mode" className="w-fit" aria-label="图片里是" value={mode} onChange={(v) => setMode(v as ScanMode)} options={[{ value: "copy", label: "试题，原样录入" }, { value: "make", label: "笔记，帮我出题" }]} />
            </Field>
            <Field label="专题（可选）" htmlFor="scan-topic" hint="留空时由 AI 建议">
              <SuggestInput id="scan-topic" value={topic} maxLength={50} onChange={setTopic} suggestions={topics} />
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button variant="primary" size="lg" loading={busy} disabled={!pictures.length} onClick={() => void recognise()}>
              {!busy && <ScanText className="size-4" aria-hidden="true" />}
              {busy ? "正在识别，一般要十几秒…" : pictures.length > 1 ? `识别这 ${pictures.length} 张` : "识别题目"}
            </Button>
            <p className="text-xs text-ink-3">点「识别」时图片才会发送给模型服务。题目需要看图时，那张图片会存为附件并附在题干后。</p>
          </>
        )}
      </div>
      {draft && (
        <div ref={results} className="min-w-0 scroll-mt-20 space-y-3 md:scroll-mt-6">
          <p className="text-sm text-ink-3">对照图片检查一遍。暂时不处理也没关系，它会留在「AI 助手 → 待确认草稿」里。</p>
          <ul>
            <DraftCard
              draft={draft}
              onDone={(added) => {
                reset();
                toast(added ? { tone: "success", title: `已加入题库 ${added} 道` } : { tone: "info", title: "已丢弃这份草稿" });
              }}
            />
          </ul>
        </div>
      )}
    </div>
  );
}
