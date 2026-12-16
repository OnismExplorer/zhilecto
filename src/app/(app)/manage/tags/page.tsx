import type { Metadata } from "next";
import { TaxonomyListPage } from "@/features/taxonomy/pages";

export const metadata: Metadata = { title: "标签" };

export default function TagsPage() {
  return <TaxonomyListPage kind="tag" />;
}
