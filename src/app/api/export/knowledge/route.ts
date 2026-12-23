import { strToU8, zipSync } from "fflate";
import { withUser } from "@/lib/db";
import { attachmentName, jsonError, PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { safeFileName } from "@/features/import-export/markdown";

/** One Markdown file per knowledge item, grouped by topic, in a ZIP archive. */
export async function GET() {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const items = await withUser(user.id, (tx) => tx<
    { title: string; summary: string; bodyMd: string; topic: string | null; tags: string | null; sourceUrl: string | null; sourceNote: string | null; archived: boolean }[]
  >`
    SELECT k.title, k.summary, k.body_md, t.name AS topic, k.source_url, k.source_note, (k.archived_at IS NOT NULL) AS archived,
      (SELECT string_agg(tg.name, ', ' ORDER BY lower(tg.name)) FROM knowledge_tags kt JOIN tags tg ON tg.id = kt.tag_id
        WHERE kt.knowledge_id = k.id) AS tags
    FROM knowledge_items k LEFT JOIN topics t ON t.id = k.topic_id
    WHERE ${tx.owner("k")} AND k.deleted_at IS NULL
    ORDER BY t.name NULLS LAST, k.title`);
  const files: Record<string, Uint8Array> = {
    "README.txt": strToU8(
      "知拾 Zhilecto 知识点导出\n\n每条知识点一个 Markdown 文件，按专题分文件夹。\n这是可阅读的内容导出，不包含复习记录；完整备份请使用 JSON 备份。\n正文中引用的外链图片没有被下载，不在保存保证范围内。\n",
    ),
  };
  const used = new Set<string>();
  for (const k of items) {
    const dir = safeFileName(k.topic ?? "未分类");
    let name = `${dir}/${safeFileName(k.title)}.md`;
    for (let i = 2; used.has(name); i++) name = `${dir}/${safeFileName(k.title)} (${i}).md`;
    used.add(name);
    const meta = [
      k.summary && `> ${k.summary.replace(/\n/g, " ")}`,
      k.tags && `标签：${k.tags}`,
      (k.sourceUrl || k.sourceNote) && `来源：${[k.sourceUrl, k.sourceNote].filter(Boolean).join(" · ")}`,
      k.archived && "状态：已归档",
    ].filter(Boolean);
    files[name] = strToU8(`# ${k.title}\n\n${meta.length ? meta.join("\n\n") + "\n\n" : ""}${k.bodyMd}\n`);
  }
  const zip = zipSync(files, { level: 6 });
  return new Response(new Blob([zip as BlobPart]), {
    headers: { ...PRIVATE_HEADERS, "Content-Type": "application/zip", "Content-Disposition": attachmentName("zhilecto-knowledge", "zip") },
  });
}
