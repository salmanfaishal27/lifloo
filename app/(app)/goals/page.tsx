import type { Metadata } from "next";
import { GoalsView } from "@/components/features/goals/goals-view";

export const metadata: Metadata = { title: "Goals" };

export default function Page() {
  return <GoalsView />;
}
