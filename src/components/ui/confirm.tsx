"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";
import { Dialog } from "./dialog";

export type ConfirmOptions = {
  title: ReactNode;
  description?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: "default" | "danger";
};

const Ctx = createContext<((o: ConfirmOptions) => Promise<boolean>) | null>(null);

/** Promise-based confirmation in the app's own dialog (replaces window.confirm). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const confirm = useCallback((o: ConfirmOptions) => {
    resolver.current?.(false);
    setOpts(o);
    setOpen(true);
    return new Promise<boolean>((resolve) => (resolver.current = resolve));
  }, []);
  const done = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpen(false);
  };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      {opts && (
        <Dialog
          open={open}
          onClose={() => done(false)}
          title={opts.title}
          description={opts.description}
          size="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => done(false)}>
                {opts.cancelText ?? "取消"}
              </Button>
              <Button variant={opts.tone === "danger" ? "destructive" : "primary"} onClick={() => done(true)} data-autofocus>
                {opts.confirmText ?? "确定"}
              </Button>
            </>
          }
        />
      )}
    </Ctx.Provider>
  );
}

export function useConfirm() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return c;
}
