import type { Metadata } from "next";
import { AssetsView } from "@/components/features/phase2/assets-view";

export const metadata: Metadata = { title: "Assets" };

export default function Page() {
  return <AssetsView />;
}
