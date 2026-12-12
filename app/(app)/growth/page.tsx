import type { Metadata } from "next";
import { GrowthView } from "@/components/features/phase2/growth-view";

export const metadata: Metadata = { title: "Growth" };

export default function Page() {
  return <GrowthView />;
}
