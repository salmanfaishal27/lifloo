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
  { slug: "overview", label: "Overview", icon: "home", desc: "Dasbor kehidupan" },
  { slug: "finance", label: "Finance", icon: "wallet", desc: "Keuangan" },
  { slug: "activities", label: "Activities", icon: "tasks", desc: "Tugas & aktivitas" },
  { slug: "habits", label: "Habits", icon: "flame", desc: "Kebiasaan" },
  { slug: "goals", label: "Goals", icon: "target", desc: "Tujuan & milestone" },
  { slug: "journal", label: "Journal", icon: "book", desc: "Jurnal & refleksi" },
  { slug: "health", label: "Health", icon: "heart", desc: "Kesehatan & kebugaran", phase2: true },
  { slug: "growth", label: "Growth", icon: "trend", desc: "Karier & belajar", phase2: true },
  { slug: "knowledge", label: "Knowledge", icon: "bookopen", desc: "Catatan & referensi", phase2: true },
  { slug: "commitments", label: "Commitments", icon: "receipt", desc: "Tagihan & langganan", phase2: true },
  { slug: "assets", label: "Assets", icon: "box", desc: "Aset pribadi", phase2: true },
  { slug: "insights", label: "Insights", icon: "chart", desc: "Laporan & wawasan" },
  { slug: "settings", label: "Settings", icon: "sliders", desc: "Pengaturan & data" },
];

export const BOTTOM_NAV = ["overview", "finance", "activities", "habits"];
