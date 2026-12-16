import type { Metadata } from "next";
import { TaxonomyListPage } from "@/features/taxonomy/pages";

export const metadata: Metadata = { title: "专题" };

export default function TopicsPage() {
  return <TaxonomyListPage kind="topic" />;
}
