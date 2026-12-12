import type { IconName } from "@/components/ui/icon";

export interface NavItem {
  slug: string;
  label: string;
  icon: IconName;
  desc: string;
  phase2?: boolean;
}

/** 13 menu LIFLOO, urutan sama dengan mockup. */
export const NAV: NavItem[] = [
  { slug: "overview", label: "Overview", icon: "home", desc: "Life dashboard" },
  { slug: "finance", label: "Finance", icon: "wallet", desc: "Money" },
  { slug: "activities", label: "Activities", icon: "tasks", desc: "Tasks & activities" },
  { slug: "habits", label: "Habits", icon: "flame", desc: "Daily routines" },
  { slug: "goals", label: "Goals", icon: "target", desc: "Goals & milestones" },
  { slug: "journal", label: "Journal", icon: "book", desc: "Journal & reflection" },
  { slug: "health", label: "Health", icon: "heart", desc: "Health & fitness", phase2: true },
  { slug: "growth", label: "Growth", icon: "trend", desc: "Career & learning", phase2: true },
  { slug: "knowledge", label: "Knowledge", icon: "bookopen", desc: "Notes & references", phase2: true },
  { slug: "commitments", label: "Commitments", icon: "receipt", desc: "Bills & subscriptions", phase2: true },
  { slug: "assets", label: "Assets", icon: "box", desc: "Personal assets", phase2: true },
  { slug: "insights", label: "Insights", icon: "chart", desc: "Reports & insights" },
  { slug: "settings", label: "Settings", icon: "sliders", desc: "Preferences & data" },
];

export const BOTTOM_NAV = ["overview", "finance", "activities", "habits"];
