"use client";

import { useMemo, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowUpRight, Bell, BookOpen, BriefcaseBusiness,
  CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp,
  CreditCard, Dumbbell, FileText, Flag, Goal, Home, LayoutDashboard, Leaf,
  ListTodo, Menu, Moon, MoreHorizontal, Plus, Search, Settings, ShieldCheck,
  Sparkles, Sun, Target, TrendingUp, Wallet, X, Zap
} from "lucide-react";

type NavItem = { label: string; icon: React.ElementType; section: string };

const nav: NavItem[] = [
  { label: "Overview", icon: LayoutDashboard, section: "WORKSPACE" },
  { label: "Finance", icon: Wallet, section: "WORKSPACE" },
  { label: "Activities", icon: ListTodo, section: "WORKSPACE" },
  { label: "Habits", icon: Activity, section: "WORKSPACE" },
  { label: "Goals", icon: Target, section: "WORKSPACE" },
  { label: "Journal", icon: BookOpen, section: "PERSONAL" },
  { label: "Health", icon: Dumbbell, section: "PERSONAL" },
  { label: "Growth", icon: BriefcaseBusiness, section: "PERSONAL" },
  { label: "Knowledge", icon: FileText, section: "PERSONAL" },
];

const transactions = [
  { title: "Monthly salary", category: "Income · Work", date: "Today, 09:12", amount: "+ Rp10.000.000", positive: true, initials: "S" },
  { title: "Room rent", category: "Housing", date: "Today, 08:40", amount: "- Rp2.300.000", positive: false, initials: "H" },
  { title: "Groceries", category: "Food & groceries", date: "Yesterday", amount: "- Rp185.000", positive: false, initials: "G" },
  { title: "Transport", category: "Mobility", date: "Yesterday", amount: "- Rp45.000", positive: false, initials: "T" },
];

const initialTasks = [
  { title: "Review monthly budget", meta: "Finance · Today", done: false, priority: "High" },
  { title: "Complete product requirements", meta: "Personal project · Today", done: false, priority: "High" },
  { title: "Read 20 pages", meta: "Learning · Today", done: true, priority: "Normal" },
  { title: "Plan next week's workouts", meta: "Health · Tomorrow", done: false, priority: "Normal" },
];

const habits = [
  { name: "Drink 2L water", detail: "Daily · Health", progress: 75, count: "3/4" },
  { name: "Read a book", detail: "Daily · Growth", progress: 100, count: "1/1" },
  { name: "Exercise", detail: "4 days / week", progress: 50, count: "2/4" },
];

const goals = [
  { name: "Build emergency fund", category: "Finance", progress: 62, value: "Rp6,2 jt / Rp10 jt", color: "teal" },
  { name: "Become a Data Engineer", category: "Career", progress: 38, value: "3 of 8 milestones", color: "blue" },
  { name: "Read 12 books", category: "Personal growth", progress: 25, value: "3 of 12 books", color: "amber" },
];

function money(n: string) { return n; }

export default function LiflooDashboard() {
  const [active, setActive] = useState("Overview");
  const [dark, setDark] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [search, setSearch] = useState("");
  const [tasks, setTasks] = useState(initialTasks);
  const [showCapture, setShowCapture] = useState(false);
  const [captureAmount, setCaptureAmount] = useState("");
  const [captureTitle, setCaptureTitle] = useState("");
  const [captureType, setCaptureType] = useState("Expense");
  const [extraTransactions, setExtraTransactions] = useState<typeof transactions>([]);

  const completed = tasks.filter(t => t.done).length;
  const allTransactions = useMemo(() => [...extraTransactions, ...transactions], [extraTransactions]);
  const visibleNav = nav.filter(n => n.label.toLowerCase().includes(search.toLowerCase()));

  function addTransaction() {
    if (!captureTitle.trim() || !captureAmount.trim()) return;
    const value = Number(captureAmount.replace(/[^\d]/g, ""));
    if (!value) return;
    const amount = `${captureType === "Income" ? "+" : "-"} Rp${value.toLocaleString("id-ID")}`;
    setExtraTransactions([{ title: captureTitle, category: captureType, date: "Just now", amount, positive: captureType === "Income", initials: captureTitle[0].toUpperCase() }, ...extraTransactions]);
    setCaptureTitle(""); setCaptureAmount(""); setShowCapture(false);
  }

  return (
    <main className={dark ? "dark min-h-screen" : "min-h-screen"}>
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
        <div className="mx-auto flex min-h-screen max-w-[1600px]">
          {mobileNav && <button aria-label="Close navigation" onClick={() => setMobileNav(false)} className="fixed inset-0 z-30 bg-black/30 lg:hidden" />}
          <aside className={`${mobileNav ? "translate-x-0" : "-translate-x-full"} fixed inset-y-0 left-0 z-40 flex w-[258px] flex-col border-r border-[var(--line)] bg-[var(--surface)] px-5 py-6 transition-transform lg:static lg:translate-x-0`}>
            <div className="mb-9 flex items-center gap-3 px-1">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#24495a] text-lg font-bold text-white">l.</div>
              <div><div className="text-[21px] font-bold tracking-[-1px]">lifloo<span className="text-[#5e8795]">.</span></div><div className="text-[10px] font-semibold tracking-[1.7px] text-[var(--muted)]">PERSONAL LIFE OS</div></div>
              <button onClick={() => setMobileNav(false)} className="ml-auto lg:hidden"><X size={18}/></button>
            </div>

            <div className="mb-3 flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-2.5">
              <Search size={15} className="text-[var(--muted)]"/>
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search menu..." className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--muted)]"/>
              <span className="rounded border border-[var(--line)] px-1.5 py-0.5 text-[9px] text-[var(--muted)]">⌘ K</span>
            </div>

            {["WORKSPACE", "PERSONAL"].map(section => (
              <div key={section} className="mb-5">
                <p className="mb-2 px-2 text-[9px] font-bold tracking-[1.5px] text-[var(--muted)]">{section}</p>
                <div className="space-y-1">
                  {visibleNav.filter(n => n.section === section).map(item => {
                    const Icon = item.icon;
                    const selected = active === item.label;
                    return <button key={item.label} onClick={() => { setActive(item.label); setMobileNav(false); }} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] transition ${selected ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]" : "text-[var(--muted)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)]"}`}>
                      <Icon size={17}/><span>{item.label}</span>{selected && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#5e8795]"/>}
                    </button>;
                  })}
                </div>
              </div>
            ))}

            <div className="mt-auto rounded-2xl border border-[var(--line)] bg-[var(--surface-soft)] p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold"><ShieldCheck size={15} className="text-[#5e8795]"/> Your space is private</div>
              <p className="text-[11px] leading-5 text-[var(--muted)]">Your personal data belongs to you. Keep your life organized in one secure space.</p>
              <button onClick={() => setActive("Settings")} className="mt-3 text-[11px] font-semibold text-[var(--accent)]">Privacy settings <ArrowUpRight size={12} className="ml-1 inline"/></button>
            </div>
            <button onClick={() => setActive("Settings")} className="mt-4 flex items-center gap-3 border-t border-[var(--line)] px-2 pt-4 text-xs text-[var(--muted)]"><Settings size={16}/> Settings <ChevronRight size={14} className="ml-auto"/></button>
          </aside>

          <section className="min-w-0 flex-1">
            <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-[var(--line)] bg-[var(--surface)]/90 px-5 backdrop-blur md:px-8">
              <div className="flex items-center gap-3">
                <button onClick={() => setMobileNav(true)} className="rounded-lg p-2 hover:bg-[var(--surface-soft)] lg:hidden"><Menu size={19}/></button>
                <div><p className="text-[11px] text-[var(--muted)]">Saturday, December 12, 2026</p><h1 className="text-[17px] font-semibold tracking-[-.3px]">{active === "Overview" ? "Good afternoon" : active}</h1></div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => setDark(!dark)} className="rounded-xl border border-[var(--line)] p-2.5 text-[var(--muted)] hover:bg-[var(--surface-soft)]" title="Toggle theme">{dark ? <Sun size={16}/> : <Moon size={16}/>}</button>
                <button className="relative rounded-xl border border-[var(--line)] p-2.5 text-[var(--muted)] hover:bg-[var(--surface-soft)]"><Bell size={16}/><span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#d28d55]"/></button>
                <button onClick={() => setShowCapture(true)} className="flex items-center gap-2 rounded-xl bg-[#24495a] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#315e70]"><Plus size={15}/> <span className="hidden sm:inline">Quick capture</span></button>
                <div className="ml-1 flex h-9 w-9 items-center justify-center rounded-full bg-[#dce8e9] text-xs font-bold text-[#24495a]">ME</div>
              </div>
            </header>

            <div className="mx-auto max-w-[1280px] px-5 py-7 md:px-8">
              {active !== "Overview" && (
                <div className="mb-5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 text-sm text-[var(--muted)]">
                  <span className="font-semibold text-[var(--text)]">{active}</span> — This section is represented by the LIFLOO starter navigation. Its full module workflow will be connected in the next development phase.
                </div>
              )}

              <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div><p className="mb-1 text-xs font-medium text-[var(--muted)]">SATURDAY, 12 DECEMBER 2026</p><h2 className="text-[27px] font-semibold tracking-[-1px]">Make today count<span className="text-[#6d929e]">.</span></h2><p className="mt-1 text-sm text-[var(--muted)]">A little progress every day adds up.</p></div>
                <button onClick={() => setShowCapture(true)} className="flex items-center justify-center gap-2 self-start rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-xs font-semibold shadow-sm hover:bg-[var(--surface-soft)]"><Zap size={14} className="text-[#c08a51]"/> Add something to your day</button>
              </div>

              <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard icon={<Wallet size={17}/>} label="Total balance" value="Rp18.450.000" change="+4.8% this month" tone="teal" foot="Across 3 accounts"/>
                <MetricCard icon={<ListTodo size={17}/>} label="Tasks completed" value={`${completed} / ${tasks.length}`} change={`${Math.round(completed/tasks.length*100)}% completion`} tone="blue" foot="Today's progress"/>
                <MetricCard icon={<Activity size={17}/>} label="Habit consistency" value="76%" change="+8% vs last week" tone="amber" foot="Last 7 days"/>
                <MetricCard icon={<Target size={17}/>} label="Active goals" value="3 goals" change="1 milestone reached" tone="violet" foot="Across 3 life areas"/>
              </div>

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.45fr_1fr]">
                <div className="space-y-5">
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_2px_12px_rgba(20,35,50,.025)]">
                    <div className="mb-5 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Financial overview</h3><p className="mt-1 text-[11px] text-[var(--muted)]">Your cash flow · December 2026</p></div><button onClick={() => setActive("Finance")} className="text-[11px] font-semibold text-[var(--accent)]">View report <ArrowUpRight size={12} className="inline"/></button></div>
                    <div className="mb-5 grid grid-cols-2 gap-4">
                      <div><div className="mb-1 flex items-center gap-1.5 text-[11px] text-[var(--muted)]"><ArrowDownLeft size={13} className="text-emerald-600"/> Income</div><p className="text-[19px] font-semibold tracking-[-.5px]">Rp10.000.000</p><p className="mt-1 text-[10px] text-emerald-600">This month</p></div>
                      <div><div className="mb-1 flex items-center gap-1.5 text-[11px] text-[var(--muted)]"><ArrowUpRight size={13} className="text-rose-500"/> Expenses</div><p className="text-[19px] font-semibold tracking-[-.5px]">Rp4.230.000</p><p className="mt-1 text-[10px] text-[var(--muted)]">This month</p></div>
                    </div>
                    <div className="flex h-[118px] items-end gap-2 border-b border-[var(--line)] pb-2">
                      {[42,58,48,72,62,82,67,91,73,61,84,76].map((h,i)=><div key={i} className="flex flex-1 flex-col items-center justify-end gap-2"><div className={`w-full rounded-t-md ${i===7 ? "bg-[#315d70]" : "bg-[#d8e4e8]"}`} style={{height:`${h}%`}}/><span className="text-[9px] text-[var(--muted)]">{["1","3","5","7","9","11","13","15","17","19","21","23"][i]}</span></div>)}
                    </div>
                    <div className="mt-3 flex items-center justify-between text-[10px] text-[var(--muted)]"><span>Daily cash flow trend</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-[#315d70]"/> Income <span className="ml-2 h-2 w-2 rounded-sm bg-[#d8e4e8]"/> Expenses</span></div>
                  </div>

                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Recent transactions</h3><p className="mt-1 text-[11px] text-[var(--muted)]">Keep an eye on your money</p></div><button onClick={() => setActive("Finance")} className="text-[11px] font-semibold text-[var(--accent)]">See all <ArrowUpRight size={12} className="inline"/></button></div>
                    <div className="space-y-1">
                      {allTransactions.slice(0,5).map((tx,i)=><div key={`${tx.title}-${i}`} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-[var(--surface-soft)]"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--surface-soft)] text-xs font-semibold text-[var(--accent)]">{tx.initials}</div><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{tx.title}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{tx.category} · {tx.date}</p></div><p className={`text-xs font-semibold ${tx.positive ? "text-emerald-600" : "text-[var(--text)]"}`}>{money(tx.amount)}</p></div>)}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Your goals</h3><p className="mt-1 text-[11px] text-[var(--muted)]">Small steps, meaningful progress</p></div><button onClick={() => setActive("Goals")} className="text-[11px] font-semibold text-[var(--accent)]">All goals <ArrowUpRight size={12} className="inline"/></button></div>
                    <div className="space-y-5">{goals.map(g=><div key={g.name}><div className="mb-2 flex items-start justify-between gap-3"><div><p className="text-xs font-semibold">{g.name}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{g.category} · {g.value}</p></div><span className="text-xs font-semibold">{g.progress}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-soft)]"><div className="h-full rounded-full bg-[#5d8995]" style={{width:`${g.progress}%`}}/></div></div>)}</div>
                  </div>
                </div>

                <div className="space-y-5">
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Today&apos;s focus</h3><p className="mt-1 text-[11px] text-[var(--muted)]">{completed} of {tasks.length} tasks completed</p></div><span className="rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)]">{Math.round(completed/tasks.length*100)}%</span></div>
                    <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[var(--surface-soft)]"><div className="h-full rounded-full bg-[#5d8995] transition-all" style={{width:`${completed/tasks.length*100}%`}}/></div>
                    <div className="space-y-1">{tasks.map((task,i)=><button key={task.title} onClick={()=>setTasks(tasks.map((t,j)=>j===i?{...t,done:!t.done}:t))} className="flex w-full items-start gap-3 rounded-xl px-2 py-3 text-left hover:bg-[var(--surface-soft)]"><span className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-md border ${task.done ? "border-[#5d8995] bg-[#5d8995] text-white" : "border-[var(--line)]"}`}>{task.done && <Check size={12}/>}</span><span className="min-w-0 flex-1"><span className={`block text-xs font-medium ${task.done ? "text-[var(--muted)] line-through" : ""}`}>{task.title}</span><span className="mt-1 block text-[10px] text-[var(--muted)]">{task.meta}</span></span><span className={`text-[9px] ${task.priority==="High"?"text-amber-600":"text-[var(--muted)]"}`}>{task.priority}</span></button>)}</div>
                    <button onClick={()=>setActive("Activities")} className="mt-3 w-full rounded-xl border border-[var(--line)] py-2.5 text-[11px] font-semibold text-[var(--muted)] hover:bg-[var(--surface-soft)]">Open task manager <ArrowUpRight size={12} className="ml-1 inline"/></button>
                  </div>

                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="mb-4 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Daily habits</h3><p className="mt-1 text-[11px] text-[var(--muted)]">Your consistency, one day at a time</p></div><button onClick={()=>setActive("Habits")} className="text-[11px] text-[var(--accent)]">View all</button></div>
                    <div className="space-y-4">{habits.map(h=><div key={h.name}><div className="mb-2 flex items-center justify-between"><div><p className="text-xs font-semibold">{h.name}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{h.detail}</p></div><span className="text-[10px] font-semibold text-[var(--muted)]">{h.count}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-soft)]"><div className="h-full rounded-full bg-[#7e9c83]" style={{width:`${h.progress}%`}}/></div></div>)}</div>
                  </div>

                  <div className="rounded-2xl bg-[#24495a] p-5 text-white">
                    <div className="mb-3 flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10"><Sparkles size={16}/></div><span className="text-xs font-semibold">LIFLOO insight</span><span className="ml-auto rounded-md bg-white/10 px-2 py-1 text-[9px]">PREVIEW</span></div>
                    <p className="text-[13px] font-medium leading-6">Consistency beats intensity. Your next small action matters more than a perfect plan.</p>
                    <p className="mt-3 text-[10px] text-white/60">Example insight · AI is not connected in this prototype.</p>
                    <button onClick={()=>setActive("Insights")} className="mt-4 text-[11px] font-semibold text-white/90">Explore insights <ArrowUpRight size={12} className="ml-1 inline"/></button>
                  </div>

                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="mb-3 flex items-center gap-2"><CalendarDays size={16} className="text-[var(--accent)]"/><h3 className="text-sm font-semibold">Coming up</h3></div>
                    {[["Pay internet bill","Tomorrow · 09:00"],["Weekly reflection","Sunday · 19:00"],["Review monthly goals","Dec 15 · 10:00"]].map((e,i)=><div key={e[0]} className="flex items-center gap-3 border-t border-[var(--line)] py-3 first:border-0"><div className="h-2 w-2 rounded-full bg-[#8aa6ad]"/><div className="flex-1"><p className="text-xs font-medium">{e[0]}</p><p className="mt-1 text-[10px] text-[var(--muted)]">{e[1]}</p></div><ChevronRight size={14} className="text-[var(--muted)]"/></div>)}
                  </div>
                </div>
              </div>
              <footer className="mt-8 flex flex-col justify-between gap-2 border-t border-[var(--line)] pt-5 text-[10px] text-[var(--muted)] sm:flex-row"><span>© 2026 LIFLOO · Your personal life, in one place.</span><span>Private Edition · Prototype UI</span></footer>
            </div>
          </section>
        </div>

        {showCapture && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCapture(false)}}><div className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-2xl"><div className="mb-5 flex items-center justify-between"><div><h3 className="text-base font-semibold">Quick capture</h3><p className="mt-1 text-xs text-[var(--muted)]">Add a transaction to your day</p></div><button onClick={()=>setShowCapture(false)} className="rounded-lg p-2 hover:bg-[var(--surface-soft)]"><X size={17}/></button></div><div className="mb-4 grid grid-cols-2 gap-2">{["Expense","Income"].map(t=><button key={t} onClick={()=>setCaptureType(t)} className={`rounded-xl border py-2.5 text-xs font-semibold ${captureType===t?"border-[#5d8995] bg-[var(--accent-soft)] text-[var(--accent)]":"border-[var(--line)] text-[var(--muted)]"}`}>{t}</button>)}</div><label className="mb-1.5 block text-xs font-medium">Description</label><input value={captureTitle} onChange={e=>setCaptureTitle(e.target.value)} placeholder="e.g. Lunch, salary..." className="mb-4 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-3 text-sm outline-none focus:border-[#5d8995]"/><label className="mb-1.5 block text-xs font-medium">Amount (IDR)</label><input value={captureAmount} onChange={e=>setCaptureAmount(e.target.value)} placeholder="e.g. 25000" inputMode="numeric" className="mb-5 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-soft)] px-3 py-3 text-sm outline-none focus:border-[#5d8995]"/><button onClick={addTransaction} className="w-full rounded-xl bg-[#24495a] py-3 text-xs font-semibold text-white hover:bg-[#315e70]">Save transaction</button><p className="mt-3 text-center text-[10px] text-[var(--muted)]">Prototype only — changes are kept in memory until refresh.</p></div></div>}
      </div>
    </main>
  );
}

function MetricCard({icon,label,value,change,tone,foot}:{icon:React.ReactNode,label:string,value:string,change:string,tone:string,foot:string}) {
  const tones: Record<string,string> = {teal:"bg-[#eaf1f2] text-[#426c78]",blue:"bg-[#edf1f8] text-[#61789d]",amber:"bg-[#f7f1e8] text-[#a17a43]",violet:"bg-[#f1eef7] text-[#8271a7]"};
  return <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[0_2px_12px_rgba(20,35,50,.025)]"><div className="mb-4 flex items-center justify-between"><div className={`flex h-8 w-8 items-center justify-center rounded-xl ${tones[tone]}`}>{icon}</div><MoreHorizontal size={17} className="text-[var(--muted)]"/></div><p className="text-[11px] text-[var(--muted)]">{label}</p><p className="mt-1 text-[21px] font-semibold tracking-[-.6px]">{value}</p><p className="mt-1 text-[10px] font-medium text-emerald-600">{change}</p><p className="mt-2 text-[10px] text-[var(--muted)]">{foot}</p></div>;
}
