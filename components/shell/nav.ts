import type { IconName } from "@/components/ui/icon";

export interface NavItem {
  slug: string;
  label: string;
  icon: IconName;
  desc: string;
  phase2?: boolean;
  /** Gradasi ikon di dock. */
  tint: [string, string];
}

/** 13 menu LIFLOO, urutan sama dengan mockup. */
export const NAV: NavItem[] = [
  { slug: "overview", label: "Overview", icon: "home", desc: "Life dashboard", tint: ["#4aa8ff", "#1459c4"] },
  { slug: "finance", label: "Finance", icon: "wallet", desc: "Money", tint: ["#3fcf7f", "#10794a"] },
  { slug: "activities", label: "Activities", icon: "tasks", desc: "Tasks & activities", tint: ["#ff9f43", "#c4560a"] },
  { slug: "habits", label: "Habits", icon: "flame", desc: "Daily routines", tint: ["#ff6b5e", "#b92a20"] },
  { slug: "goals", label: "Goals", icon: "target", desc: "Goals & milestones", tint: ["#e2564f", "#8f2350"] },
  { slug: "journal", label: "Journal", icon: "book", desc: "Journal & reflection", tint: ["#d9a441", "#8a5a10"] },
  { slug: "health", label: "Health", icon: "heart", desc: "Health & fitness", phase2: true, tint: ["#ff6f91", "#c0275a"] },
  { slug: "growth", label: "Growth", icon: "trend", desc: "Career & learning", phase2: true, tint: ["#35c6c0", "#0d7375"] },
  { slug: "knowledge", label: "Knowledge", icon: "bookopen", desc: "Notes & references", phase2: true, tint: ["#8b8cf0", "#4a46b0"] },
  { slug: "commitments", label: "Commitments", icon: "receipt", desc: "Bills & subscriptions", phase2: true, tint: ["#c7894f", "#80491d"] },
  { slug: "assets", label: "Assets", icon: "box", desc: "Personal assets", phase2: true, tint: ["#7f9bb5", "#47607a"] },
  { slug: "insights", label: "Insights", icon: "chart", desc: "Reports & insights", tint: ["#2fc0ea", "#0c6c9c"] },
  { slug: "settings", label: "Settings", icon: "sliders", desc: "Preferences & data", tint: ["#9a9a92", "#55554f"] },
];

export const BOTTOM_NAV = ["overview", "finance", "activities", "habits"];
