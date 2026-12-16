"use client";

import { Crown } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/choice";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { callAction } from "@/lib/result";
import { setUserRolesAction } from "../actions";
import { PERMISSIONS, type Permission } from "../permissions";

type RoleOption = { id: string; name: string; description: string; permissions: Permission[]; assigned: boolean };

/**
 * An account's console roles, for whoever manages roles. Roles with a permission the editor lacks
 * cannot be changed by them, and only a super administrator ticks 超级管理员.
 */
export function UserRoles({
  userId,
  email,
  roles,
  superAdmin,
  actor,
}: {
  userId: string;
  email: string;
  roles: RoleOption[];
  superAdmin: boolean;
  actor: { superAdmin: boolean; permissions: Permission[] };
}) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [isSuper, setSuper] = useState(superAdmin);
  const [chosen, setChosen] = useState(roles.filter((r) => r.assigned).map((r) => r.id));
  const [pending, start] = useTransition();
  const dirty = isSuper !== superAdmin || chosen.length !== roles.filter((r) => r.assigned).length || roles.some((r) => r.assigned !== chosen.includes(r.id));
  const holds = (r: RoleOption) => r.permissions.every((p) => actor.permissions.includes(p));
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        <li className="py-2.5">
          <Checkbox
            checked={isSuper}
            disabled={!actor.superAdmin}
            onChange={setSuper}
            label={
              <span className="inline-flex items-center gap-1.5">
                <Crown className="size-3.5 text-pine" aria-hidden="true" />
                超级管理员
              </span>
            }
            description={actor.superAdmin ? "拥有全部权限，可以任免其他超级管理员。" : "只有超级管理员可以任免。"}
          />
        </li>
        {roles.map((r) => (
          <li key={r.id} className="py-2.5">
            <Checkbox
              checked={chosen.includes(r.id)}
              disabled={!holds(r)}
              onChange={(on) => setChosen((list) => (on ? [...list, r.id] : list.filter((x) => x !== r.id)))}
              label={r.name}
              description={
                (holds(r) ? "" : "含有你没有的权限，不能分配或收回。") + r.permissions.map((p) => PERMISSIONS[p].label).join("、")
              }
            />
          </li>
        ))}
      </ul>
      {!roles.length && <p className="text-sm text-ink-3">还没有角色，可以在「角色与权限」中新建。</p>}
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="primary"
          disabled={!dirty}
          loading={pending}
          onClick={async () => {
            if (isSuper && !superAdmin && !(await confirm({ title: `把 ${email} 设为超级管理员？`, description: "超级管理员拥有全部权限，包括任免其他超级管理员。", confirmText: "设为超级管理员" }))) return;
            start(async () => {
              const res = await callAction(() => setUserRolesAction(userId, { superAdmin: isSuper, roles: chosen }));
              if (!res.ok) return void toast({ title: "保存失败", description: res.message, tone: "error" });
              toast({ title: "角色已保存", tone: "success" });
              router.refresh();
            });
          }}
        >
          保存角色
        </Button>
      </div>
    </div>
  );
}
