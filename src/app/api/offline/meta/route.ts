import { NextResponse } from "next/server";
import { withUser } from "@/lib/db";
import { jsonError, PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { listTopics } from "@/features/taxonomy/service";

/** Who is signed in and which topics exist (for the offline page's pack form). */
export async function GET() {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "未登录。");
  const topics = await withUser(user.id, (tx) => listTopics(tx));
  return NextResponse.json(
    { ok: true, data: { user: { id: user.id, displayName: user.displayName }, topics: topics.map((t) => ({ id: t.id, name: t.name, count: t.questionCount })) } },
    { headers: PRIVATE_HEADERS },
  );
}
