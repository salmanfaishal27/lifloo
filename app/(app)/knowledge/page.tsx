import type { Metadata } from "next";
import { KnowledgeView } from "@/components/features/phase2/knowledge-view";

export const metadata: Metadata = { title: "Knowledge" };

export default function Page() {
  return <KnowledgeView />;
}
