"use client";

import { Check, Download, Link2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { CARD_H, CARD_W, cardAssets, drawInviteCard, type InviteCardData } from "@/features/share/card-canvas";

const draw = async (canvas: HTMLCanvasElement, data: InviteCardData, url: string) => {
  const ctx = canvas.getContext("2d");
  if (ctx) drawInviteCard(ctx, data, { ...(await cardAssets()), url });
};

const fileName = (data: InviteCardData) => `知拾邀请-${data.expiresAt.slice(0, 10)}.png`;

/**
 * The invite as an image to send: who invites, what 知拾 is, how long the link lasts, and the
 * link's QR code (with the brand mark) in the corner. Save it, copy the link, or share both.
 */
export function InviteCardDialog({ open, onClose, data, url }: { open: boolean; onClose: () => void; data: InviteCardData; url: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState<"save" | "copy" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  useEffect(() => {
    if (!open) return;
    let live = true;
    // The dialog mounts its body on open: draw once the canvas is there.
    const id = requestAnimationFrame(() => {
      if (live && ref.current) void draw(ref.current, data, url);
    });
    return () => {
      live = false;
      cancelAnimationFrame(id);
    };
  }, [open, data, url]);
  const image = async () => {
    const c = document.createElement("canvas");
    c.width = CARD_W;
    c.height = CARD_H;
    await draw(c, data, url);
    return new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
  };
  const flash = (what: "save" | "copy") => {
    setDone(what);
    setTimeout(() => setDone(null), 1800);
  };
  const text = `${data.inviter ? `${data.inviter} 邀请你加入知拾` : "邀请你加入知拾"}：${url}`;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="邀请卡片"
      description="把图片发给要邀请的人，扫描右下角的二维码就能打开注册页。卡片上的链接和刚才生成的一样，只显示这一次。"
      footer={
        <>
          {canShare && (
            <Button
              variant="secondary"
              onClick={async () => {
                setError(null);
                try {
                  const blob = await image();
                  const file = blob ? new File([blob], fileName(data), { type: "image/png" }) : null;
                  if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
                  else await navigator.share({ text, url });
                } catch (e) {
                  if (!(e instanceof DOMException && e.name === "AbortError")) setError("没有完成，请再试一次。");
                }
              }}
            >
              <Share2 className="size-4" aria-hidden="true" />
              分享到…
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text);
                flash("copy");
              } catch {
                setError("无法写入剪贴板，请手动复制链接。");
              }
            }}
          >
            {done === "copy" ? <Check className="size-4" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
            {done === "copy" ? "已复制" : "复制链接"}
          </Button>
          <Button
            variant="primary"
            onClick={async () => {
              setError(null);
              const blob = await image();
              if (!blob) return setError("没有生成图片，请再试一次。");
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = fileName(data);
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 4000);
              flash("save");
            }}
          >
            {done === "save" ? <Check className="size-4" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {done === "save" ? "已保存" : "保存图片"}
          </Button>
        </>
      }
    >
      <div className="mx-auto w-full max-w-[19rem] py-2">
        <canvas
          ref={ref}
          width={CARD_W}
          height={CARD_H}
          role="img"
          aria-label={text}
          data-testid="invite-card"
          className="h-auto w-full rounded-card shadow-[0_0_0_1px_rgb(var(--shade)/0.06),var(--shadow-lg)]"
        />
      </div>
      {error && (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      )}
    </Dialog>
  );
}
