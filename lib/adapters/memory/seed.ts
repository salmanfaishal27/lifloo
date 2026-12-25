/**
 * Data contoh — dipindahkan dari mockup LIFLOO v0.4 (hari ini = 2026-12-12).
 * Semua nominal rupiah bilangan bulat. Semuanya karangan: JANGAN memakai nama bank, merchant, perusahaan, atau orang
 * nyata di sini, karena isinya ikut ke demo publik (lib/showcase/seed.ts) dan ke bundel browser.
 */
import { DEFAULT_THRESHOLDS } from "../../domain/financial-health/thresholds";
import { addDays, dayOfWeek, DEMO_TODAY } from "../../domain/time";
import type {
  Account, AgendaItem, Asset, Bill, Budget, Category, Goal, Habit, HabitCheckin, JournalEntry, Note,
  Snapshot, Task, Transaction,
} from "../../domain/types";

const TODAY = DEMO_TODAY;

const accounts: Account[] = [
  { id: "a1", name: "Main Bank", type: "Bank", purpose: "spendable", openingBalance: 12_500_000 },
  { id: "a2", name: "Cash Wallet", type: "Cash", purpose: "spendable", openingBalance: 850_000 },
  { id: "a3", name: "E-Wallet", type: "E-wallet", purpose: "spendable", openingBalance: 325_000 },
  { id: "a4", name: "Emergency Fund", type: "Savings", purpose: "emergency", openingBalance: 20_000_000 },
  { id: "a5", name: "Old Bank Account", type: "Bank", purpose: "other", openingBalance: 0, archived: true },
];

const categories: Category[] = [
  { name: "Food & Drink", kind: "expense", subcategories: ["Restaurants", "Groceries"], essential: true, fixed: false, debt: false },
  { name: "Transport", kind: "expense", subcategories: ["Fuel", "Ride-hailing", "Parking"], essential: true, fixed: false, debt: false },
  { name: "Bills", kind: "expense", subcategories: ["Electricity", "Internet", "Phone credit"], essential: true, fixed: true, debt: false },
  { name: "Entertainment", kind: "expense", subcategories: ["Streaming", "Outings"], essential: false, fixed: false, debt: false },
  { name: "Shopping", kind: "expense", subcategories: ["Clothing", "Household"], essential: false, fixed: false, debt: false },
  { name: "Health", kind: "expense", subcategories: ["Medicine", "Doctor"], essential: true, fixed: false, debt: false },
  { name: "Debt & Installments", kind: "expense", subcategories: ["Phone installment"], essential: true, fixed: true, debt: true },
  { name: "Salary", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
  { name: "Freelance", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
  { name: "Other", kind: "income", subcategories: [], essential: false, fixed: false, debt: false },
];

const budgets: Budget[] = Object.entries({
  "Food & Drink": 2_500_000, Transport: 800_000, Bills: 1_800_000, Entertainment: 250_000, Shopping: 250_000, Health: 400_000,
}).map(([category, amount]) => ({ month: "2026-12", category, amount }));

type TxRow = [id: string, date: string, kind: Transaction["kind"], amount: number, acc: string, to: string, cat: string, sub: string, note: string];
const txRows: TxRow[] = [
  ["t1", "2026-12-01", "income", 18500000, "a1", "", "Salary", "", "Monthly salary"],
  ["t2", "2026-12-02", "expense", 85000, "a3", "", "Food & Drink", "Restaurants", "Team lunch"],
  ["t3", "2026-12-02", "expense", 412000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  ["t4", "2026-12-03", "expense", 350000, "a1", "", "Bills", "Electricity", "Electricity token"],
  ["t5", "2026-12-03", "expense", 385000, "a1", "", "Bills", "Internet", "Monthly internet"],
  ["t6", "2026-12-04", "expense", 120000, "a3", "", "Transport", "Ride-hailing", "Ride to client office"],
  ["t7", "2026-12-05", "transfer", 3000000, "a1", "a4", "", "", "Emergency fund deposit"],
  ["t8", "2026-12-05", "expense", 186000, "a2", "", "Food & Drink", "Restaurants", "Family dinner"],
  ["t9", "2026-12-06", "expense", 55000, "a3", "", "Entertainment", "Streaming", "Music subscription"],
  ["t10", "2026-12-07", "expense", 298000, "a1", "", "Shopping", "Clothing", "Work shirt"],
  ["t11", "2026-12-08", "expense", 240000, "a1", "", "Health", "Doctor", "GP consultation"],
  ["t12", "2026-12-08", "income", 2750000, "a1", "", "Freelance", "", "Landing page project"],
  ["t13", "2026-12-09", "expense", 175000, "a1", "", "Transport", "Fuel", "Motorbike fuel"],
  ["t14", "2026-12-10", "expense", 460000, "a1", "", "Food & Drink", "Groceries", "Weekly groceries"],
  ["t15", "2026-12-11", "expense", 98000, "a3", "", "Food & Drink", "Restaurants", "Coffee & lunch"],
  ["t16", "2026-12-11", "expense", 150000, "a1", "", "Entertainment", "Outings", "Exhibition ticket"],
  ["t17", "2026-11-01", "income", 18500000, "a1", "", "Salary", "", "Monthly salary"],
  ["t18", "2026-11-04", "expense", 1050000, "a1", "", "Shopping", "Household", "Home supplies"],
  ["t19", "2026-11-12", "expense", 2100000, "a1", "", "Food & Drink", "Groceries", "Monthly groceries"],
  ["t20", "2026-11-20", "expense", 1250000, "a1", "", "Bills", "Electricity", "Electricity & internet"],
  ["t21", "2026-11-24", "expense", 640000, "a1", "", "Transport", "Fuel", "Fuel & parking"],
];
const transactions: Transaction[] = txRows.map(([id, date, kind, amount, accountId, to, category, subcategory, note]) => ({
  id, date, kind, amount, accountId, toAccountId: to || undefined, category, subcategory, note,
}));

const bills: Bill[] = [
  { id: "c1", name: "Home electricity", amount: 350000, dueDate: "2026-12-20", frequency: "Monthly", paid: false, category: "Bills" },
  { id: "c2", name: "Home internet", amount: 385000, dueDate: "2026-12-03", frequency: "Monthly", paid: true, paidOn: "2026-12-03", category: "Bills" },
  { id: "c3", name: "Video streaming", amount: 186000, dueDate: "2026-12-15", frequency: "Monthly", paid: false, subscription: true, category: "Entertainment" },
  { id: "c4", name: "Music streaming", amount: 55000, dueDate: "2026-12-06", frequency: "Monthly", paid: true, paidOn: "2026-12-06", subscription: true, category: "Entertainment" },
  { id: "c5", name: "Phone installment (7/12)", amount: 725000, dueDate: "2026-12-10", frequency: "Monthly", paid: false, category: "Debt & Installments" },
  { id: "c6", name: "Health insurance premium", amount: 1450000, dueDate: "2026-12-28", frequency: "Quarterly", paid: false, category: "Health" },
  { id: "c7", name: "Domain & hosting", amount: 480000, dueDate: "2027-01-05", frequency: "Yearly", paid: false, subscription: true, category: "Bills" },
];

const tasks: Task[] = [
  { id: "k1", title: "File annual tax return", description: "Attach withholding slips and a summary of freelance income.", status: "In progress", priority: "High", area: "Finance", startDate: "2026-12-05", dueDate: "2026-12-10" },
  { id: "k2", title: "Renew motorbike registration", description: "", status: "Not started", priority: "High", area: "Home", startDate: "", dueDate: "2026-12-09" },
  { id: "k3", title: "Draft client project proposal", description: "Scope, timeline, and cost estimate.", status: "In progress", priority: "High", area: "Work", startDate: "2026-12-10", dueDate: "2026-12-14", goalId: "g2" },
  { id: "k4", title: "Review this month's budget", description: "", status: "Not started", priority: "Medium", area: "Finance", startDate: "", dueDate: "2026-12-12" },
  { id: "k5", title: "Service bedroom AC", description: "", status: "Not started", priority: "Medium", area: "Home", startDate: "", dueDate: "2026-12-15" },
  { id: "k6", title: "Buy a birthday gift for a friend", description: "", status: "Not started", priority: "Medium", area: "Home", startDate: "", dueDate: "2026-12-18" },
  { id: "k7", title: "Read chapter 5 of the habits book", description: "", status: "Not started", priority: "Low", area: "Learning", startDate: "", dueDate: "2026-12-20" },
  { id: "k8", title: "Back up holiday photos to drive", description: "", status: "Done", priority: "Low", area: "Home", startDate: "", dueDate: "2026-12-11", doneOn: "2026-12-11" },
  { id: "k9", title: "Book dentist appointment", description: "", status: "Done", priority: "Medium", area: "Health", startDate: "", dueDate: "2026-12-13", doneOn: "2026-12-10" },
];

const agendaRaw: Record<string, [string, string, boolean][]> = {
  "2026-12-12": [["08:00", "Morning routine", true], ["10:00", "Focus session: client proposal", false], ["13:00", "Personal admin", false], ["19:00", "Daily review", false]],
  "2026-12-13": [["07:00", "Morning 5 km run", false], ["12:00", "Family lunch", false]],
  "2026-12-14": [["10:00", "Client meeting (online)", false], ["16:00", "Send client proposal", false]],
  "2026-12-15": [["14:00", "AC technician visit", false]],
  "2026-12-18": [["19:00", "Friend's birthday dinner", false]],
  "2026-12-20": [["09:00", "Weekly review", false]],
  "2026-12-24": [["18:00", "Family gathering", false]],
};
let ag = 0;
const agenda: AgendaItem[] = Object.entries(agendaRaw).flatMap(([date, items]) =>
  items.map(([time, title, done]) => ({ id: `ag${++ag}`, date, time, title, done })),
);

const habits: Habit[] = [
  { id: "h1", name: "Exercise 30 min", days: [0, 1, 3, 5], target: "30 min", kind: "bangun" },
  { id: "h2", name: "Read 20 min", days: [0, 1, 2, 3, 4, 5, 6], target: "20 min", kind: "bangun" },
  { id: "h3", name: "Morning meditation", days: [0, 1, 2, 3, 4, 5, 6], target: "10 min", kind: "bangun" },
  { id: "h4", name: "Evening journal", days: [0, 1, 2, 3, 4, 5, 6], target: "1 entry", kind: "bangun" },
  { id: "h5", name: "Drink 2 L of water", days: [0, 1, 2, 3, 4, 5, 6], target: "2 L", kind: "bangun" },
  { id: "h6", name: "Cut social media scrolling", days: [0, 1, 2, 3, 4, 5, 6], target: "Max. 60 min", kind: "kurangi" },
];

/** Parameter pembangkit riwayat check-in contoh: [seed, run (hari berurutan terakhir), today (sudah check-in hari ini)]. */
const habitSeeds: Record<string, [number, number, boolean]> = {
  h1: [2, 3, false], h2: [1, 12, false], h3: [3, 5, true], h4: [4, 2, false], h5: [0, 8, true], h6: [2, 4, false],
};
export function genCheckins(today = TODAY): HabitCheckin[] {
  const out: HabitCheckin[] = [];
  for (const h of habits) {
    const [seed, run, todayDone] = habitSeeds[h.id];
    for (let i = 0; i < 30; i++) {
      const d = addDays(today, -i);
      if (!h.days.includes(dayOfWeek(d))) continue;
      const on = i === 0 ? todayDone : i <= run ? true : (i * 3 + seed) % 5 !== 0;
      if (on) out.push({ habitId: h.id, date: d, note: "", time: "07:" + String(10 + ((i * 7) % 50)).padStart(2, "0") });
    }
  }
  const k = out.find((c) => c.habitId === "h2" && c.date === addDays(today, -1));
  if (k) k.note = "Finished chapter 4, notes in Knowledge";
  return out;
}

const goals: Goal[] = [
  { id: "g1", name: "Emergency fund: 6× monthly expenses", description: "Build a financial cushion covering 6 months of regular expenses.", category: "Finance", status: "Active", dueDate: "2027-06-30", method: "nilai", target: 60_000_000, unit: "Rp", linkedAccountId: "a4", milestones: [], log: [["2026-12-05", "Balance increased by Rp 3,000,000 (transfer)"]] },
  { id: "g2", name: "Launch side product (MVP)", description: "From research to the first paying user.", category: "Career", status: "Active", dueDate: "2027-03-31", method: "milestone", milestones: [
    { id: "m1", title: "Market research", dueDate: "2026-11-05", done: true, doneOn: "2026-11-05" },
    { id: "m2", title: "Clickable prototype", dueDate: "2026-12-01", done: true, doneOn: "2026-12-01" },
    { id: "m3", title: "Test with 10 users", dueDate: "2026-12-28", done: false },
    { id: "m4", title: "Public release", dueDate: "2027-02-15", done: false },
    { id: "m5", title: "First paying customer", dueDate: "2027-03-31", done: false },
  ], log: [["2026-12-01", 'Milestone "Clickable prototype" done']] },
  { id: "g3", name: "Run 10 km without stopping", description: "Gradually increase running distance each week.", category: "Health", status: "Active", dueDate: "2027-03-31", method: "nilai", current: 7, target: 10, unit: "km", milestones: [], log: [["2026-12-07", "Longest distance updated to 7 km"]] },
  { id: "g4", name: "Learn Spanish (A1 level)", description: "", category: "Learning", status: "Paused", dueDate: "2027-09-30", method: "milestone", milestones: [
    { id: "m6", title: "Alphabet & pronunciation", dueDate: "2026-10-15", done: true, doneOn: "2026-10-20" },
    { id: "m7", title: "500 basic vocabulary words", dueDate: "2027-03-01", done: false },
    { id: "m8", title: "Take a practice test", dueDate: "2027-08-01", done: false },
  ], log: [["2026-11-20", "Status changed to Paused"]] },
  { id: "g5", name: "Family trip to Portugal", description: "", category: "Family", status: "Planned", dueDate: "2027-10-30", method: "milestone", milestones: [], log: [] },
];

const journal: JournalEntry[] = [
  { id: "j1", date: "2026-12-11", title: "A productive day", text: "The client proposal draft is almost done and the afternoon workout felt easy. Need to be stricter about closing the laptop before 9 pm.", mood: 4, tags: ["work", "gratitude"] },
  { id: "j2", date: "2026-12-10", title: "Tired but relieved", text: "Tax return is halfway done. Short on sleep, so tomorrow starts earlier with no afternoon coffee.", mood: 3, tags: ["finance", "health"] },
  { id: "j3", date: "2026-12-08", title: "Landing page project finished", text: "The client is happy and payment came in. Celebrating with a simple family dinner.", mood: 5, tags: ["work", "gratitude"] },
  { id: "j4", date: "2026-12-05", title: "Not enough sleep", text: "Stayed up watching too long. Mood was low all day. Plan: screens off by 10:30 pm.", mood: 2, tags: ["health"] },
  { id: "j5", date: "2026-12-01", title: "Start of a new month", text: "Drew up this month's budget and set three priorities for the month: tax return, client proposal, emergency fund.", mood: 4, tags: ["review", "finance"] },
  { id: "j6", date: "2026-11-29", title: "Weekly review", text: "Reading habit is consistent; only 2 of 4 workouts done. Next week, schedule a Sunday morning run.", mood: 3, tags: ["review"] },
];

const notes: Note[] = [
  { id: "o1", title: "Side product idea", text: "A shared shopping list for housemates. Validate with 10 interviews.", tags: ["idea", "product"], date: "2026-12-09" },
  { id: "o2", title: "Habits book summary, chapters 1–4", text: "Small 1% changes every day; focus on identity, not outcomes. Build cue, craving, response, reward.", tags: ["books", "habits"], date: "2026-12-03" },
  { id: "o3", title: "Freelance income tax", text: "Keep all withholding slips in one folder and set money aside from every invoice.", tags: ["tax", "finance"], date: "2026-11-27" },
  { id: "o4", title: "Weekly grocery list", text: "Eggs, leafy greens, fish, tempeh, fruit, 5 kg rice.", tags: ["home"], date: "2026-11-22" },
];

const assets: Asset[] = [
  { id: "s1", name: 'Work laptop 14"', boughtOn: "2024-03-12", price: 17_500_000, warrantyUntil: "2026-03-12", nextServiceDate: "2027-01-10", nextServiceTitle: "Clean fan & reapply thermal paste", estimatedValue: 11_000_000 },
  { id: "s2", name: "City scooter", boughtOn: "2022-08-20", price: 24_500_000, warrantyUntil: "2024-08-20", nextServiceDate: "2026-12-09", nextServiceTitle: "Annual vehicle tax / registration", estimatedValue: 17_500_000 },
  { id: "s3", name: "Two-door fridge", boughtOn: "2023-05-02", price: 5_200_000, warrantyUntil: "2028-05-02", nextServiceDate: "2027-05-02", nextServiceTitle: "Check refrigerant & door seal", estimatedValue: 4_000_000 },
  { id: "s4", name: "Mirrorless camera", boughtOn: "2025-01-18", price: 14_800_000, warrantyUntil: "2027-01-18", nextServiceDate: "2027-02-01", nextServiceTitle: "Clean sensor", estimatedValue: 12_500_000 },
];

/** Tata letak Overview bawaan (tanpa widget teks tetap: quote/vision/values sudah dihapus). */
export function defaultWidgets(): { id: string; on: boolean }[] {
  return ["activity", "priority", "finance", "finhealth", "habits", "goals", "upcoming", "cal", "focus", "focusmode", "briefing", "inbox", "links", "networth"]
    // finance, networth, briefing: angkanya sudah ada di tile Overview; bisa dinyalakan lewat dialog Layout.
    .map((id) => ({ id, on: !["finance", "networth", "briefing"].includes(id) }));
}

/** Preferensi bawaan (dipakai seed contoh dan seed kosong). */
export function defaultPrefs(): Snapshot["workspace"]["prefs"] {
  return { timezone: "Asia/Jakarta", dateFormat: "short", currency: "IDR", density: "nyaman", autosave: true, backupSchedule: "mati", aiEnabled: false, aiScope: { tx: false, task: false, jr: false, hab: false } };
}

/**
 * Snapshot KOSONG untuk mode `supabase`: modul yang belum tersambung ke database (Activities/Inbox/Agenda,
 * Knowledge, Growth, Top 3, Links, Focus) dimulai dari koleksi kosong, TIDAK PERNAH dari data contoh.
 * Juga dasar bagi bagian Workspace lokal (widgets) — prefs/ambang/profil ditimpa dari database.
 */
export function createEmptySeed(): Snapshot {
  return {
    accounts: [], transactions: [], categories: [], budgets: [], bills: [], debts: [], savings: [],
    tasks: [], inbox: [], agenda: [],
    habits: [], checkins: [], goals: [], journal: [], notes: [], assets: [],
    health: { weight: [], sleep: [], water: 0, exercise: [] },
    skills: [], applications: [],
    workspace: {
      profile: { displayName: "Owner" },
      prefs: defaultPrefs(),
      financeHealth: { ...DEFAULT_THRESHOLDS },
      widgets: defaultWidgets(),
      top3: { day: [], week: [] },
      focusRefs: [],
      categoryRules: [],
      links: [],
      backups: [],
      devices: [],
    },
  };
}

/** Snapshot awal. Selalu mengembalikan salinan baru (aman dimutasi oleh adapter). */
export function createSeed(): Snapshot {
  return structuredClone({
    accounts, transactions, categories, budgets, bills, debts: [], savings: [], tasks,
    inbox: [
      { id: "i1", title: "Review monthly budget", done: false },
      { id: "i2", title: "Plan next week's workouts", done: false },
      { id: "i3", title: "Tidy up personal notes", done: false },
    ],
    agenda,
    habits,
    checkins: genCheckins(),
    goals,
    journal,
    notes,
    assets,
    health: {
      weight: [["2026-11-14", 74.6], ["2026-11-21", 74.3], ["2026-11-28", 74.1], ["2026-12-02", 74.2], ["2026-12-07", 73.8], ["2026-12-11", 73.5]],
      sleep: [7.0, 6.5, 7.5, 5.5, 7.2, 7.8, 7.3],
      water: 1.6,
      exercise: [["2026-12-11", "Light run", 35, "min"], ["2026-12-09", "Strength training", 45, "min"], ["2026-12-07", "Run", 40, "min"]],
    },
    skills: [["Illustration", 70], ["Project planning", 55], ["Public speaking", 45], ["Spanish", 15]],
    applications: [
      { company: "Example Studio", role: "Illustrator", status: "HR interview", updatedOn: "2026-12-10" },
      { company: "Sample Press", role: "Layout Designer", status: "Submitted", updatedOn: "2026-12-04" },
      { company: "Demo Workshop", role: "Project Coordinator", status: "Rejected", updatedOn: "2026-11-20" },
    ],
    workspace: {
      financeHealth: { ...DEFAULT_THRESHOLDS },
      prefs: { ...defaultPrefs(), backupSchedule: "harian" },
      profile: { displayName: "Owner" },
      widgets: defaultWidgets(),
      top3: {
        day: [["d1", "Send client proposal"], ["d2", "Finish tax return"], ["d3", "Run 5 km"]],
        week: [["w1", "Test prototype with 5 users"], ["w2", "Add to emergency fund"], ["w3", "Weekly review & plan for next week"]],
      },
      focusRefs: ["d1"],
      categoryRules: [],
      links: [["Wikipedia", "https://www.wikipedia.org"], ["OpenStreetMap", "https://www.openstreetmap.org"], ["Project Gutenberg", "https://www.gutenberg.org"], ["Internet Archive", "https://archive.org"], ["Khan Academy", "https://www.khanacademy.org"], ["Wikivoyage", "https://www.wikivoyage.org"]],
      backups: [
        { id: "b1", at: "2026-12-12 02:00", size: "412 KB", auto: true, records: { accounts: 5, transactions: 21, tasks: 9, habits: 6, goals: 5, journal: 6 } },
        { id: "b2", at: "2026-12-05 02:00", size: "396 KB", auto: true, records: { accounts: 5, transactions: 14, tasks: 8, habits: 6, goals: 5, journal: 4 } },
        { id: "b3", at: "2026-11-28 21:14", size: "371 KB", auto: false, records: { accounts: 4, transactions: 9, tasks: 7, habits: 5, goals: 4, journal: 3 } },
      ],
      devices: [
        { id: "v1", name: "Browser (this device)", lastActive: "Active now", current: true },
        { id: "v2", name: "Phone browser", lastActive: "Last active yesterday", current: false },
      ],
    },
  });
}
