import type { Metadata } from "next";
import { HealthView } from "@/components/features/phase2/health-view";

export const metadata: Metadata = { title: "Health" };

export default function Page() {
  return <HealthView />;
}
