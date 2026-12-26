import type { Metadata } from "next";
import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/icon";

export const metadata: Metadata = {
  title: "About this project",
  description: "What LIFLOO is, how it is built, and the reasons behind its main design decisions.",
};
// Tanpa cache inkremental di OpenNext (open-next.config.ts), halaman statis tidak punya tempat simpan; sama seperti /login.
export const dynamic = "force-dynamic";

const REPO = "https://github.com/salmanfaishal27/lifloo";

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "wallet", title: "Money", text: "Accounts, transactions, budgets, debts and savings targets, plus a rule-based check of financial health." },
  { icon: "tasks", title: "Tasks and agenda", text: "Tasks with subtasks and repeats, an inbox for quick notes, and a calendar." },
  { icon: "target", title: "Habits and goals", text: "Habit check-ins with streaks, and goals tracked by milestones or by a number." },
  { icon: "book", title: "Journal and insights", text: "Entries with mood and tags, and reports that bring the other areas together." },
];

const TECH: [string, string][] = [
  ["Interface", "Next.js 15, React 19, TypeScript, Tailwind CSS 4"],
  ["Data", "PostgreSQL on Supabase, with SQL functions and views"],
  ["Hosting", "Cloudflare Workers"],
  ["Checks", "Vitest, PGlite and GitHub Actions. Every deployment must first pass the type check, lint, unit tests, database tests and a build."],
];

const DECISIONS: [string, string][] = [
  ["The demo is the real app", "It uses the same screens and calculations as the private version. Only the data source changes, so there is no second copy to keep up to date, and the demo never loads the owner's data."],
  ["The database enforces the money rules", "It rejects invalid amounts and categories no matter where a change comes from, so a mistake in one screen cannot save an invalid entry."],
  ["A transfer is one action", "Both sides are saved together, and a repeated request does not create a second transfer. Transfers never count as income or spending, because that would distort every report."],
  ["Backups are built to be checked", "Each backup records row counts and checksums. A restore is a trial run by default, so problems show up before anything is written."],
];

/** Halaman portofolio publik: teks statis saja, tanpa data, sesi, atau AppProvider. */
export default function AboutPage() {
  return (
    <main className="wrap about">
      <header className="top">
        <div>
          <h1>About this project</h1>
          <p className="dt">LIFLOO, a personal life dashboard</p>
        </div>
        <Link prefetch={false} href="/overview" className="btn">Back to the app</Link>
      </header>

      <section className="sec">
        <h2>The problem</h2>
        <p>Personal finance data ends up spread across bank apps, notes and spreadsheets, and one transfer counted twice makes every report wrong. LIFLOO keeps money in one place with tasks, habits, goals and a journal, so there is one set of numbers to trust.</p>
      </section>

      <section className="sec">
        <h2>What it does</h2>
        <ul className="ab-grid">
          {FEATURES.map((f) => (
            <li key={f.title} className="card"><h3><Icon name={f.icon} size={16} />{f.title}</h3><p>{f.text}</p></li>
          ))}
        </ul>
        <p className="ab-note">Knowledge and Growth are early previews and do not save data yet.</p>
      </section>

      <section className="sec">
        <h2>Role</h2>
        <p>LIFLOO is a personal project, designed for and used by its owner, <a href="https://github.com/salmanfaishal27">salmanfaishal27</a> on GitHub. The private version has one user. Everything in the public demo is invented.</p>
      </section>

      <section className="sec">
        <h2>Technology</h2>
        <dl className="ab-tech">
          {TECH.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </section>

      <section className="sec">
        <h2>Key decisions, and why</h2>
        <ul className="ab-grid">
          {DECISIONS.map(([t, why]) => <li key={t} className="card"><h3>{t}</h3><p>{why}</p></li>)}
        </ul>
      </section>

      <div className="ab-end">
        <Link prefetch={false} href="/overview" className="btn pri">Explore the demo</Link>
        <a href={REPO} className="btn"><Icon name="ext" size={16} />View the code on GitHub</a>
      </div>
    </main>
  );
}
