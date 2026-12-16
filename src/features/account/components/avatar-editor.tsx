"use client";

import { Camera, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { UserAvatar } from "@/components/shell/user-avatar";
import { callAction } from "@/lib/result";
import { removeAvatarAction, uploadAvatarAction } from "../actions";

const OUT = 256;
const VIEW = 240;

/**
 * Picks a picture, lets the person frame it in a circle (drag to move, slider to zoom) and uploads
 * a 256×256 square made in the browser — the original never leaves the device.
 */
export function AvatarEditor({ name, email, url, frame }: { name: string | null; email: string; url: string | null; frame?: string }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [pending, start] = useTransition();

  // The picture covers the square at zoom 1; pos moves it, kept so the square stays covered.
  const geometry = (image: HTMLImageElement, size: number, z: number, p: { x: number; y: number }) => {
    const scale = (Math.max(size / image.naturalWidth, size / image.naturalHeight) * z);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    const maxX = (w - size) / 2;
    const maxY = (h - size) / 2;
    const x = Math.max(-maxX, Math.min(maxX, p.x * (size / VIEW)));
    const y = Math.max(-maxY, Math.min(maxY, p.y * (size / VIEW)));
    return { w, h, dx: (size - w) / 2 + x, dy: (size - h) / 2 + y };
  };

  useEffect(() => {
    const c = canvas.current;
    if (!c || !img) return;
    const ctx = c.getContext("2d")!;
    const g = geometry(img, VIEW, zoom, pos);
    ctx.clearRect(0, 0, VIEW, VIEW);
    ctx.drawImage(img, g.dx, g.dy, g.w, g.h);
  }, [img, zoom, pos]);

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) return void toast({ title: "请选择 PNG、JPEG 或 WebP 图片", tone: "error" });
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        setZoom(1);
        setPos({ x: 0, y: 0 });
        setImg(image);
      };
      image.onerror = () => toast({ title: "无法读取这张图片", tone: "error" });
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const save = () =>
    start(async () => {
      if (!img) return;
      const out = document.createElement("canvas");
      out.width = OUT;
      out.height = OUT;
      const g = geometry(img, OUT, zoom, pos);
      out.getContext("2d")!.drawImage(img, g.dx, g.dy, g.w, g.h);
      // WebP where the browser can encode it, JPEG otherwise (Safari).
      let blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/webp", 0.86));
      if (!blob || blob.type !== "image/webp") blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.88));
      if (!blob) return void toast({ title: "无法生成头像", tone: "error" });
      const form = new FormData();
      form.set("avatar", new File([blob], "avatar", { type: blob.type }));
      const res = await callAction(() => uploadAvatarAction(form));
      if (!res.ok) return void toast({ title: "上传失败", description: res.message, tone: "error" });
      setImg(null);
      toast({ title: "头像已更新", tone: "success" });
      router.refresh();
    });

  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={name} email={email} url={url} frame={frame} className="size-16 text-2xl" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => input.current?.click()}>
          <Camera className="size-4" aria-hidden="true" />
          {url ? "更换头像" : "上传头像"}
        </Button>
        {url && (
          <Button
            size="sm"
            variant="danger-ghost"
            loading={pending && !img}
            onClick={() =>
              start(async () => {
                const res = await callAction(() => removeAvatarAction());
                if (!res.ok) return void toast({ title: "移除失败", description: res.message, tone: "error" });
                router.refresh();
              })
            }
          >
            <Trash2 className="size-4" aria-hidden="true" />
            移除
          </Button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <Dialog
        open={img !== null}
        onClose={() => setImg(null)}
        title="调整头像"
        description="拖动图片调整位置，用滑块缩放。"
        size="sm"
        footer={
          <>
            <Button onClick={() => setImg(null)}>取消</Button>
            <Button variant="primary" loading={pending} onClick={save}>
              保存头像
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-4">
          <canvas
            ref={canvas}
            width={VIEW}
            height={VIEW}
            className="cursor-grab touch-none rounded-full bg-paper-2 shadow-[0_0_0_4px_var(--surface),0_0_0_5px_var(--line)] active:cursor-grabbing"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) setPos({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            aria-label="头像预览"
          />
          <label className="flex w-full items-center gap-3 text-sm text-ink-3">
            缩放
            <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-[var(--pine)]" />
          </label>
        </div>
      </Dialog>
    </div>
  );
}
