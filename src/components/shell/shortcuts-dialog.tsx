"use client";

import { Dialog } from "@/components/ui/dialog";
import { Kbd, Keys, useModKey } from "@/components/ui/kbd";
import type { ReactNode } from "react";

/** Every keyboard shortcut in one place (opened with ?). Keep in step with the pages' handlers. */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mod = useModKey();
  const groups: { title: string; rows: [ReactNode, string][] }[] = [
    {
      title: "全局",
      rows: [
        [<Keys key="k" keys={[mod, "K"]} />, "搜索与跳转"],
        [<Kbd key="s">/</Kbd>, "搜索与跳转（不在输入框中时）"],
        [<Kbd key="q">?</Kbd>, "打开这份快捷键列表"],
        [<Kbd key="e">Esc</Kbd>, "关闭对话框、菜单与面板"],
      ],
    },
    {
      title: "练习",
      rows: [
        [<Keys key="sp" keys={["空格"]} />, "问答题：查看要点；客观题：提交"],
        [<Keys key="123" keys={["1", "2", "3"]} />, "自评：不会 · 模糊 · 熟悉"],
        [<Keys key="aj" keys={["A", "…", "J"]} />, "选择题选项"],
        [<Keys key="lr" keys={["←", "→"]} />, "上一题 · 下一题"],
        [<Kbd key="sk">S</Kbd>, "跳过本题"],
      ],
    },
    {
      title: "考试",
      rows: [
        [<Keys key="lr" keys={["←", "→"]} />, "上一题 · 下一题"],
        [<Keys key="aj" keys={["A", "…", "J"]} />, "选择题选项"],
      ],
    },
    {
      title: "知识卡片与图谱",
      rows: [
        [<Keys key="sp" keys={["空格"]} />, "卡片：翻面"],
        [<Keys key="123" keys={["1", "2", "3"]} />, "卡片：自评"],
        [<Kbd key="e">Esc</Kbd>, "图谱：取消选中，再按返回上一层"],
      ],
    },
  ];
  return (
    <Dialog open={open} onClose={onClose} title="快捷键" description="在输入框里打字时，单个字母的快捷键不会触发。">
      <div className="grid gap-x-8 gap-y-6 py-1 sm:grid-cols-2">
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-3">{g.title}</h3>
            <dl className="space-y-2">
              {g.rows.map(([keys, label], i) => (
                <div key={i} className="flex items-center justify-between gap-3 text-sm">
                  <dt className="text-ink-2">{label}</dt>
                  <dd className="shrink-0">{keys}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
