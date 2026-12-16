import type { Metadata } from "next";
import { TaxonomyDetailPage } from "@/features/taxonomy/pages";

export const metadata: Metadata = { title: "专题" };

export default async function TopicPage({ params }: PageProps<"/manage/topics/[id]">) {
  return <TaxonomyDetailPage kind="topic" id={(await params).id} />;
}
