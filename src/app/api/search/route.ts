import { withUser } from "@/lib/db";
import { jsonError, PRIVATE_HEADERS, routeUser } from "@/lib/http";
import { mdToPlain } from "@/lib/plain-text";
import { parseQuestionFilters } from "@/features/questions/filters";
import { listQuestions } from "@/features/questions/service";
import { listKnowledge } from "@/features/knowledge/service";
import { parseKnowledgeFilters } from "@/features/knowledge/filters";
import { nameMatch, planSearch } from "@/features/search/synonyms";

/** Global search for the command palette: questions, knowledge items, topics and tags. */
export async function GET(request: Request) {
  const user = await routeUser();
  if (!user) return jsonError(401, "UNAUTHENTICATED", "登录已过期，请重新登录。");
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return Response.json({ terms: [], questions: [], knowledge: [], topics: [], tags: [] }, { headers: PRIVATE_HEADERS });
  const data = await withUser(user.id, async (tx) => {
    const plan = await planSearch(tx, q);
    const [questions, knowledge, topics, tags] = await Promise.all([
      listQuestions(tx, parseQuestionFilters({ q })),
      // The same word-by-word search as the knowledge list (title, summary and body).
      listKnowledge(tx, parseKnowledgeFilters({ q })),
      tx<{ id: string; name: string }[]>`SELECT id, name FROM topics WHERE ${tx.owner()} AND ${nameMatch(tx, "name", q, plan)} ORDER BY name LIMIT 4`,
      tx<{ id: string; name: string }[]>`SELECT id, name FROM tags WHERE ${tx.owner()} AND ${nameMatch(tx, "name", q, plan)} ORDER BY name LIMIT 4`,
    ]);
    return {
      terms: plan.marks,
      questions: questions.items.slice(0, 6).map((x) => ({ id: x.id, title: mdToPlain(x.prompt, 80), type: x.type, topic: x.topicName, match: x.match ?? null })),
      knowledge: knowledge.items.slice(0, 5).map((k) => ({ id: k.id, title: k.title, topic: k.topicName, match: k.match ?? null })),
      topics,
      tags,
    };
  });
  return Response.json(data, { headers: PRIVATE_HEADERS });
}
