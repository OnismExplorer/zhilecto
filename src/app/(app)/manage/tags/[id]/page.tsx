import type { Metadata } from "next";
import { TaxonomyDetailPage } from "@/features/taxonomy/pages";

export const metadata: Metadata = { title: "标签" };

export default async function TagPage({ params }: PageProps<"/manage/tags/[id]">) {
  return <TaxonomyDetailPage kind="tag" id={(await params).id} />;
}
