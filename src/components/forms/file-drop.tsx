"use client";

import { clsx } from "clsx";
import { Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

/** File picker with drag & drop. Reading happens in the browser; nothing is uploaded here. */
export function FileDrop({
  accept,
  onFile,
  onFiles,
  multiple,
  hint,
  disabled,
  label = "选择文件",
  icon,
  children,
}: {
  accept: string;
  onFile?: (file: File) => void;
  /** With `multiple`: receives every dropped or picked file. */
  onFiles?: (files: File[]) => void;
  multiple?: boolean;
  hint: ReactNode;
  disabled?: boolean;
  label?: string;
  icon?: ReactNode;
  /** Another way in, under the button (拍照). */
  children?: ReactNode;
}) {
  const deliver = (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length || disabled) return;
    if (multiple && onFiles) onFiles(files);
    else onFile?.(files[0]);
  };
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        deliver(e.dataTransfer.files);
      }}
      className={clsx(
        "flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
        over ? "border-pine bg-pine-soft/60" : "border-line-strong bg-surface",
      )}
    >
      <span className="flex size-11 items-center justify-center rounded-2xl bg-pine-soft text-pine">
        {icon ?? <Upload className="size-5" aria-hidden="true" />}
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        className="mt-4 rounded-lg text-body font-medium text-pine underline-offset-4 hover:underline disabled:opacity-50"
      >
        {label}
      </button>
      {children}
      <span className="mt-1 text-sm text-ink-3 pointer-coarse:hidden">或拖拽到这里</span>
      <span className="mt-3 text-xs text-ink-3">{hint}</span>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        aria-label={label}
        onChange={(e) => {
          deliver(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}
