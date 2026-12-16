"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { deleteRoleAction, saveRoleAction } from "../actions";
import { PERMISSION_GROUPS, PERMISSIONS, withImplied, type Permission } from "../permissions";

export type EditableRole = { id: string; name: string; description: string; permissions: Permission[] };

/**
 * Makes or changes a role: a name, a line on what it is for, and its permissions by group. A
 * permission the editor does not hold is shown but cannot be ticked (the server refuses it too);
 * ticking one that needs another ticks that as well.
 */
export function RoleEditor({ initial, held }: { initial?: EditableRole; held: Permission[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [chosen, setChosen] = useState<Permission[]>(initial?.permissions ?? []);
  const [error, setError] = useState<{ message: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();
  const implied = new Set(withImplied(chosen).filter((p) => !chosen.includes(p)));
  const toggle = (p: Permission, on: boolean) => setChosen((list) => (on ? [...list, p] : list.filter((x) => x !== p)));
  const reset = () => {
    setName(initial?.name ?? "");
    setDescription(initial?.description ?? "");
    setChosen(initial?.permissions ?? []);
    setError(null);
  };
  return (
    <>
      {initial ? (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`编辑角色「${initial.name}」`}>
          <Pencil className="size-4" aria-hidden="true" />
          编辑
        </Button>
      ) : (
        <Button variant="primary" onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          新建角色
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        dismissible={!pending}
        title={initial ? `编辑角色「${initial.name}」` : "新建角色"}
        description="角色是一组后台权限。一个账号可以有多个角色，权限取它们的合集。"
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={pending}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await callAction(() => saveRoleAction(initial?.id ?? null, { name, description, permissions: chosen }));
                  if (!res.ok) return setError({ message: res.message, fields: res.fieldErrors as Record<string, string> | undefined });
                  toast({ title: initial ? "角色已更新" : "角色已创建", tone: "success" });
                  setOpen(false);
                  if (!initial) reset();
                  router.refresh();
                })
              }
            >
              {initial ? "保存" : "创建"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && !error.fields?.name && <Alert tone="error">{error.message}</Alert>}
          <Field label="名称" htmlFor="role-name" required error={error?.fields?.name}>
            <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="例如：运营、客服、审计员" />
          </Field>
          <Field label="说明" htmlFor="role-desc" hint="可选，写给其他管理员看">
            <Textarea id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} rows={2} />
          </Field>
          <fieldset className="space-y-4">
            <legend className="mb-2 text-sm font-medium">权限</legend>
            {PERMISSION_GROUPS.map((group) => (
              <div key={group} className="rounded-xl border border-line px-3 py-2">
                <div className="py-1 text-xs font-medium text-ink-3">{group}</div>
                <ul className="divide-y divide-line">
                  {(Object.keys(PERMISSIONS) as Permission[])
                    .filter((p) => PERMISSIONS[p].group === group)
                    .map((p) => {
                      const mine = held.includes(p);
                      const on = chosen.includes(p) || implied.has(p);
                      return (
                        <li key={p} className="py-2">
                          <Checkbox
                            checked={on}
                            disabled={!mine || implied.has(p)}
                            onChange={(v) => toggle(p, v)}
                            label={PERMISSIONS[p].label}
                            description={
                              !mine ? `${PERMISSIONS[p].description}（你没有这项权限，不能授予）` : implied.has(p) ? `${PERMISSIONS[p].description}（其他已选权限需要它）` : PERMISSIONS[p].description
                            }
                          />
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))}
          </fieldset>
        </div>
      </Dialog>
    </>
  );
}

export function DeleteRole({ id, name, members }: { id: string; name: string; members: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="danger-ghost"
      loading={pending}
      aria-label={`删除角色「${name}」`}
      onClick={async () => {
        const ok = await confirm({
          title: `删除角色「${name}」？`,
          description: members ? `${members} 个账号会失去这个角色带来的权限。` : "目前没有账号使用这个角色。",
          confirmText: "删除",
          tone: "danger",
        });
        if (!ok) return;
        start(async () => {
          const res = await callAction(() => deleteRoleAction(id));
          if (!res.ok) return void toast({ title: "删除失败", description: res.message, tone: "error" });
          toast({ title: "角色已删除", tone: "success" });
          router.refresh();
        });
      }}
    >
      <Trash2 className="size-4" aria-hidden="true" />
    </Button>
  );
}
