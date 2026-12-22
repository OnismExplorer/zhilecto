import "server-only";
import { ActionFailure } from "@/lib/action-failure";
import type { Tx } from "@/lib/db";
import { searchPlan, type SearchPlan } from "@/lib/search";
import { readSynonyms, SYNONYM_LIMITS, synonymKey } from "@/lib/synonyms";

/**
 * An account's own search synonyms: groups of words in profiles.search_synonyms (JSON), used
 * together with the built-in table (src/lib/synonyms.ts).
 */
export async function listSynonyms(tx: Tx): Promise<string[][]> {
  const [p] = await tx<{ searchSynonyms: string | null }[]>`SELECT search_synonyms FROM profiles WHERE ${tx.owner()}`;
  return readSynonyms(p?.searchSynonyms);
}

/** What to look for when the signed-in account searches for `q`. */
export async function planSearch(tx: Tx, q: string): Promise<SearchPlan> {
  return searchPlan(q, await listSynonyms(tx));
}

/** A name (topic, tag) that contains the query, or a synonym when the whole query names one thing. */
export function nameMatch(tx: Tx, column: string, q: string, plan: SearchPlan) {
  const words = [q, ...(plan.groups.length === 1 ? plan.groups[0].alts : [])];
  return tx`(${tx.join(words.map((w) => tx.contains(column, w)), " OR ")})`;
}

async function write(tx: Tx, ownerId: string, change: (groups: string[][]) => string[][]) {
  // The row to lock may not exist yet (it is made on first use).
  await tx`INSERT INTO profiles (owner_id) VALUES (${ownerId}) ON CONFLICT (owner_id) DO NOTHING`;
  const [p] = await tx<{ searchSynonyms: string | null }[]>`SELECT search_synonyms FROM profiles WHERE owner_id = ${ownerId}${tx.forUpdate()}`;
  const next = change(readSynonyms(p?.searchSynonyms));
  await tx`UPDATE profiles SET search_synonyms = ${next.length ? JSON.stringify(next) : null}, updated_at = ${tx.now} WHERE owner_id = ${ownerId}`;
  return next;
}

const shares = (a: string[], b: string[]) => a.some((x) => b.some((y) => synonymKey(x) === synonymKey(y)));

/** Adds a group; groups that share a word with it become one with it. */
export function addSynonyms(tx: Tx, ownerId: string, words: string[]) {
  return write(tx, ownerId, (groups) => {
    const joined = groups.filter((g) => shares(g, words));
    const merged = [...joined.flat(), ...words].filter((w, i, all) => all.findIndex((x) => synonymKey(x) === synonymKey(w)) === i);
    if (merged.length > SYNONYM_LIMITS.words) throw new ActionFailure("LIMIT", `一组最多 ${SYNONYM_LIMITS.words} 个词。`);
    const rest = groups.filter((g) => !joined.includes(g));
    if (rest.length >= SYNONYM_LIMITS.groups) throw new ActionFailure("LIMIT", `最多添加 ${SYNONYM_LIMITS.groups} 组同义词。`);
    return [merged, ...rest];
  });
}

/** Removes the group with exactly these words. */
export function removeSynonyms(tx: Tx, ownerId: string, words: string[]) {
  const id = JSON.stringify(words);
  return write(tx, ownerId, (groups) => groups.filter((g) => JSON.stringify(g) !== id));
}
