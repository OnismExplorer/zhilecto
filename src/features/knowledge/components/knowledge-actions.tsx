"use client";

import { ArchiveToggle } from "@/components/content/archive-toggle";
import { setKnowledgeArchivedAction } from "../actions";

export function KnowledgeArchiveButton({ knowledgeId, archived }: { knowledgeId: string; archived: boolean }) {
  return <ArchiveToggle archived={archived} save={(next) => setKnowledgeArchivedAction(knowledgeId, next)} restoreLabel="恢复" noun="条知识" />;
}
