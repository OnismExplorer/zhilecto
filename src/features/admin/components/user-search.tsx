"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SearchField } from "@/components/ui/search-field";

/** Searches accounts by email or name (submits to the page's own URL, keeping the status filter). */
export function UserSearch({ q, status }: { q: string; status: string }) {
  const router = useRouter();
  const [value, setValue] = useState(q);
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const p = new URLSearchParams();
        if (value.trim()) p.set("q", value.trim());
        if (status !== "all") p.set("status", status);
        router.push(`/admin/users${p.size ? `?${p}` : ""}`);
      }}
      className="w-full sm:max-w-xs"
    >
      <SearchField value={value} onValueChange={setValue} placeholder="搜索邮箱或名称" aria-label="搜索用户" />
    </form>
  );
}
