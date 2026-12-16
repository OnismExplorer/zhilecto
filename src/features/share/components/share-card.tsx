"use client";

import { Check, Download, Link2, MessageCircle, Share2, Unlink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { callAction, type ActionResult } from "@/lib/result";
import { CARD_H, CARD_W, cardAssets, drawCard, inviteLine } from "../card-canvas";
import { revokeShareAction } from "../actions";
import { nativeUrl, openNative } from "@/features/miniprogram/bridge";
import { useInMiniProgram } from "@/features/miniprogram/use-mini-program";
import type { ShareCardData } from "../types";

/** The card, drawn at full resolution and shown scaled to its box. */
export function ShareCardCanvas({ data, url, className }: { data: ShareCardData; url: string | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    void cardAssets().then((assets) => {
      const c = ref.current;
      const ctx = c?.getContext("2d");
      if (!live || !c || !ctx) return;
      drawCard(ctx, data, { ...assets, url });
    });
    return () => {
      live = false;
    };
  }, [data, url]);
  return (
    <canvas
      ref={ref}
      width={CARD_W}
      height={CARD_H}
      role="img"
      aria-label={inviteLine(data)}
      className={className ?? "h-auto w-full rounded-card shadow-[0_0_0_1px_rgb(var(--shade)/0.06),var(--shadow-lg)]"}
    />
  );
}

const fileName = (data: ShareCardData) =>
  data.kind === "weekly"
    ? `知拾周报-${data.from}.png`
    : data.kind === "recap"
      ? `知拾回顾-${data.key}.png`
      : data.kind === "garden"
        ? `知拾花园-${data.month}.png`
        : data.kind === "exam"
          ? `知拾考试-${data.date}.png`
          : `知拾练习-${data.date}.png`;

/**
 * Preview and share: save the image, copy the link with a line of invitation, or the system
 * share sheet (phones). The link is created on the first of these, never just by opening.
 */
export function ShareDialog({
  open,
  onClose,
  data,
  share,
  title = "分享成果",
}: {
  open: boolean;
  onClose: () => void;
  data: ShareCardData;
  /** Creates (or returns) the share link's token. */
  share: () => Promise<ActionResult<{ token: string }>>;
  title?: string;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "copy" | "native" | "wechat" | "stop" | null>(null);
  const [done, setDone] = useState<"save" | "copy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = token ? `${window.location.origin}/c/${token}` : null;
  // Inside the mini program the web-view can neither save the image nor open a share sheet: a
  // native page forwards the card to a WeChat chat instead.
  const miniProgram = useInMiniProgram();
  const canNative = !miniProgram && typeof navigator !== "undefined" && "share" in navigator;

  const ensureLink = async () => {
    if (token) return `${window.location.origin}/c/${token}`;
    const res = await callAction(share);
    if (!res.ok) {
      setError(res.message);
      return null;
    }
    setToken(res.data.token);
    return `${window.location.origin}/c/${res.data.token}`;
  };
  /** The image with the link printed on it (drawn again once the link exists). */
  const image = async (link: string) => {
    const c = document.createElement("canvas");
    c.width = CARD_W;
    c.height = CARD_H;
    drawCard(c.getContext("2d")!, data, { ...(await cardAssets()), url: link });
    return new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  };
  const flash = (what: "save" | "copy") => {
    setDone(what);
    setTimeout(() => setDone(null), 1800);
  };
  const run = async (what: "save" | "copy" | "native" | "wechat", fn: (link: string) => Promise<void>) => {
    setError(null);
    setBusy(what);
    try {
      const link = await ensureLink();
      if (link) await fn(link);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError("没有完成，请再试一次。");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={
        miniProgram ? "发给微信好友，或复制链接；对方打开就能看到这张卡片。" : "保存图片发给朋友，或复制链接；对方打开链接就能看到这张卡片。"
      }
      footer={
        <>
          {token && (
            <Button
              variant="danger-ghost"
              loading={busy === "stop"}
              onClick={async () => {
                setBusy("stop");
                const res = await callAction(() => revokeShareAction(token));
                setBusy(null);
                if (!res.ok) return setError(res.message);
                setToken(null);
              }}
              className="sm:mr-auto"
            >
              <Unlink className="size-4" aria-hidden="true" />
              停止分享链接
            </Button>
          )}
          {canNative && (
            <Button
              variant="secondary"
              loading={busy === "native"}
              onClick={() =>
                run("native", async (link) => {
                  const blob = await image(link);
                  const file = blob ? new File([blob], fileName(data), { type: "image/png" }) : null;
                  const text = `${inviteLine(data)} ${link}`;
                  if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
                  else await navigator.share({ text, url: link });
                })
              }
            >
              <Share2 className="size-4" aria-hidden="true" />
              分享到…
            </Button>
          )}
          <Button
            variant="secondary"
            loading={busy === "copy"}
            onClick={() =>
              run("copy", async (link) => {
                await navigator.clipboard.writeText(`${inviteLine(data)} ${link}`);
                flash("copy");
              })
            }
          >
            {done === "copy" ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
            {done === "copy" ? "已复制" : "复制链接"}
          </Button>
          {miniProgram && (
            <Button
              variant="primary"
              loading={busy === "wechat"}
              onClick={() =>
                run("wechat", async (link) => {
                  const card = link.slice(link.lastIndexOf("/c/") + 3);
                  await openNative(nativeUrl("/pages/share/index", { token: card, title: inviteLine(data) }));
                })
              }
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              发给微信好友
            </Button>
          )}
          {!miniProgram && (
            <Button
              variant="primary"
              loading={busy === "save"}
              onClick={() =>
                run("save", async (link) => {
                  const blob = await image(link);
                  if (!blob) throw new Error("no image");
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = fileName(data);
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                  flash("save");
                })
              }
            >
              {done === "save" ? <Check className="size-4" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
              {done === "save" ? "已保存" : "保存图片"}
            </Button>
          )}
        </>
      }
    >
      <div className="mx-auto w-full max-w-[19rem] py-2">
        <ShareCardCanvas data={data} url={url} />
      </div>
      {url && <p className="mt-3 text-center text-xs break-all text-ink-3">{url}</p>}
      {error && (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
