import type { Metadata } from "next";
import { ActivitiesView } from "@/components/features/activities/activities-view";

export const metadata: Metadata = { title: "Activities" };

export default function Page() {
  return <ActivitiesView />;
}
