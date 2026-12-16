"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/choice";
import { DOCK_EVENT, readDockOn, setDockOn } from "@/lib/dock-pref";

/** The phone's tool dock, on or off on this device (it can also be put away from the dock itself). */
export function DockSetting() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const read = () => setOn(readDockOn());
    read();
    window.addEventListener(DOCK_EVENT, read);
    return () => window.removeEventListener(DOCK_EVENT, read);
  }, []);
  return (
    <Switch
      checked={on}
      onChange={(v) => {
        setOn(v);
        setDockOn(v);
      }}
      label="显示工具坞"
      description="屏幕右下角的快捷工具：回到顶部、继续练习、字号、搜索、深浅色。页面在顶部时只露出边缘的小把手。"
    />
  );
}
