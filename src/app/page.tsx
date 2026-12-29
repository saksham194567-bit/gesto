import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  Clock,
  Download,
  Flame,
  Globe,
  ListChecks,
  Lock,
  MailCheck,
  Network,
  Share2,
  ShieldCheck,
  StickyNote,
  Target,
  WifiOff,
} from "lucide-react";
import { logoMark as LogoMark } from "@/components/ui/logo";
import { HeroVisual } from "@/components/landing/hero-visual";
import { Intro, Reveal } from "@/components/landing/motion";

export const metadata: Metadata = {
  title: "Gesto — Plan with purpose. Move with intent.",
  description:
    "A calm, premium workspace for your calendar, tasks, habits, goals, notes and mind maps. No AI, no ads — just honest tools built from your own records.",
};

const FEATURES = [
  {
    icon: CalendarDays,
    title: "Calendar",
    body: "Day, 3-day, week, month and agenda views. Recurring events expand cleanly without duplicates, with all-day items, descriptions, colours, conflict warnings and timezone-aware scheduling.",
  },
  {
    icon: ListChecks,
    title: "Tasks",
    body: "Due dates, priorities, categories, notes and recurring tasks. Search, filter and sort, complete or reopen, and clear overdue work with bulk actions and destructive-action confirmations.",
  },
  {
    icon: Flame,
    title: "Habits",
    body: "Yes/no or measurable habits with flexible weekly frequency. Log check-ins, correct past days and watch streaks and completion rates build from your real history.",
  },
  {
    icon: Target,
    title: "Goals",
    body: "Break a goal into milestones or track a numeric target. Link tasks, see progress computed from your records, and keep a completion history as priorities change.",
  },
  {
    icon: StickyNote,
    title: "Notes",
    body: "A quiet writing space with automatic saving and a visible save status. Organise with tags and pins, search everything, and export a note as Markdown.",
  },
  {
    icon: Share2,
    title: "Mind maps",
    body: "Branch ideas outward from a central thought. Nodes, notes and connectors lay out automatically — pan, zoom, fit to screen, and come back to the exact view you left.",
  },
  {
    icon: BarChart3,
    title: "Analytics",
    body: "Charts with a plain-language definition for every figure. See completed tasks, habit consistency, goal progress and scheduled time across 7 days to 12 months.",
  },
  {
    icon: WifiOff,
    title: "Offline-aware",
    body: "Your workspace is cached per account in your browser. Changes made offline queue up and replay when you reconnect — and Gesto never says “synced” while anything is pending.",
  },
] as const;

const PRINCIPLES = [
  {
    icon: ShieldCheck,
    title: "No AI. Ever.",
    body: "Nothing is generated, guessed or “recommended” for you. There is no chatbot, no model and no third-party AI service anywhere in Gesto.",
  },
  {
    icon: Check,
    title: "Real records only",
    body: "Dashboard figures, habit streaks, goal percentages and analytics are calculated from what you actually saved. New accounts see honest empty states, not sample data.",
  },
  {
    icon: Lock,
    title: "Private by isolation",
    body: "Every data request is checked against your account on the server. Two people using Gesto can never see or touch each other's tasks, notes or maps.",
  },
  {
    icon: MailCheck,
    title: "Built for real security",
    body: "Email verification with one-time codes, salted password hashing, rolling sessions you can review and revoke, and rate limits on sensitive actions.",
  },
  {
    icon: Globe,
    title: "Works in your time",
    body: "Pick your time zone, week start, date and time format, and 12- or 24-hour clock. Switch between the obsidian dark theme and a bright daylight one.",
  },
  {
    icon: Download,
    title: "Yours to take with you",
    body: "Export everything as JSON at any time, export notes as Markdown, or permanently delete your account and all of its data from Settings.",
  },
] as const;

const STEPS = [
  {
    n: "01",
    title: "Create your account",
    body: "Sign up and confirm your email with a six-digit code. Until it's verified, the planner stays locked.",
  },
  {
    n: "02",
    title: "Shape your days",
    body: "Capture tasks, block time in the calendar, build habits you can keep and write ideas down before they fade.",
  },
  {
    n: "03",
    title: "See honest progress",
    body: "Goals, streaks and analytics grow from what you logged — never from inflated estimates or guesses.",
  },
] as const;

export default function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-obsidian text-text">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-obsidian/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5">
          <Link href="/" className="flex items-center gap-2.5 rounded-lg no-underline outline-none focus-visible:ring-2 focus-visible:ring-emerald">
            <LogoMark className="h-8 w-8 rounded-lg shadow-[0_0_24px_-8px_var(--color-glow)]" />
            <span className="font-manrope text-xl font-bold tracking-tight text-text">Gesto</span>
          </Link>
          <nav aria-label="Landing" className="ml-8 hidden items-center gap-7 text-sm text-fg-muted md:flex">
            <a href="#features" className="no-underline transition-colors hover:text-text">
              Features
            </a>
            <a href="#principles" className="no-underline transition-colors hover:text-text">
              Principles
            </a>
            <a href="#how" className="no-underline transition-colors hover:text-text">
              How it works
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
            <Link
              href="/auth/login"
              className="rounded-lg px-3 py-2 text-sm font-medium text-secondary no-underline transition-colors hover:text-text"
            >
              Sign in
            </Link>
            <Link
              href="/auth/register"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald px-4 text-sm font-semibold text-obsidian no-underline shadow-[0_0_28px_-8px_var(--color-glow)] transition-colors hover:bg-mint"
            >
              Start planning
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute -top-48 left-1/2 h-[640px] w-[980px] -translate-x-1/2 rounded-full bg-emerald/[0.11] blur-[130px]" />
          <div className="absolute right-[-10%] top-[30%] h-[420px] w-[420px] rounded-full bg-[#38BDF8]/[0.06] blur-[120px]" />
          <div
            className="absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                "linear-gradient(rgba(140,255,176,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(140,255,176,0.05) 1px, transparent 1px)",
              backgroundSize: "64px 64px",
              maskImage: "radial-gradient(ellipse 75% 60% at 50% 20%, black 10%, transparent 72%)",
              WebkitMaskImage: "radial-gradient(ellipse 75% 60% at 50% 20%, black 10%, transparent 72%)",
            }}
          />
        </div>

        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-6 lg:pb-24 lg:pt-20">
          <div className="relative z-10 text-center lg:text-left">
            <Intro>
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald/25 bg-emerald/[0.07] px-3.5 py-1.5 text-xs font-medium text-mint">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald shadow-[0_0_10px_2px_var(--color-glow)]" aria-hidden="true" />
                Personal productivity, intentional by design
              </p>
            </Intro>
            <Intro delay={0.08}>
              <h1 className="mt-6 font-manrope text-[2.6rem] font-bold leading-[1.04] tracking-tight text-text sm:text-6xl lg:text-[4.1rem]">
                Plan with purpose.
                <br />
                <span className="bg-gradient-to-r from-emerald via-mint to-emerald bg-clip-text text-transparent">
                  Move with intent.
                </span>
              </h1>
            </Intro>
            <Intro delay={0.16}>
              <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-secondary sm:text-lg lg:mx-0">
                Gesto brings your calendar, tasks, habits, goals, notes and mind maps into one calm, obsidian-dark workspace.
                Every figure comes from your own records — no AI, no noise, no clutter.
              </p>
            </Intro>
            <Intro delay={0.24}>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
                <Link
                  href="/auth/register"
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald px-6 text-base font-semibold text-obsidian no-underline shadow-[0_0_44px_-10px_var(--color-glow)] transition-colors hover:bg-mint sm:w-auto"
                >
                  Create your account
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/auth/login"
                  className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-emerald/30 bg-surface/50 px-6 text-base font-medium text-text no-underline backdrop-blur transition-colors hover:bg-emerald/10 sm:w-auto"
                >
                  Sign in
                </Link>
              </div>
            </Intro>
            <Intro delay={0.32}>
              <ul className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-fg-muted lg:justify-start">
                {["No AI features", "No ads or tracking", "Export or delete anytime"].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-emerald" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </Intro>
          </div>

          <Intro delay={0.2} y={24} className="relative">
            <HeroVisual />
            <p className="sr-only">
              Illustration of the Gesto workspace: a task for today, a habit logged, a goal at sixty-eight percent, and an
              upcoming calendar event.
            </p>
          </Intro>
        </div>

        {/* Module strip */}
        <Reveal>
          <div className="relative mx-auto max-w-6xl px-5 pb-14">
            <div className="glass flex flex-wrap items-center justify-center gap-x-7 gap-y-3 rounded-2xl px-5 py-4 text-xs font-medium text-fg-muted sm:text-sm">
              {[
                { icon: CalendarDays, label: "Calendar" },
                { icon: ListChecks, label: "Tasks" },
                { icon: Flame, label: "Habits" },
                { icon: Target, label: "Goals" },
                { icon: StickyNote, label: "Notes" },
                { icon: Network, label: "Mind maps" },
                { icon: BarChart3, label: "Analytics" },
              ].map(({ icon: Icon, label }) => (
                <span key={label} className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 text-emerald" aria-hidden="true" />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* ── Features ───────────────────────────────────────────────────────── */}
      <section id="features" className="relative scroll-mt-20 border-t border-border/60 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald">Everything in one place</p>
            <h2 className="mt-3 font-manrope text-3xl font-bold tracking-tight text-text sm:text-4xl">
              A complete workspace, nothing you don&apos;t need
            </h2>
            <p className="mt-4 text-base leading-relaxed text-secondary">
              Eight focused tools that share the same dates, priorities and truths. Change something in one place and the
              rest of Gesto reflects it immediately.
            </p>
          </Reveal>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f, i) => {
              const Icon = f.icon;
              return (
                <Reveal key={f.title} delay={(i % 4) * 0.06}>
                  <article className="group h-full rounded-2xl border border-border bg-surface/60 p-5 transition-colors hover:border-emerald/30 hover:bg-surface">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald/25 bg-emerald/10 text-emerald transition-shadow group-hover:shadow-[0_0_26px_-6px_var(--color-glow)]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 font-manrope text-base font-semibold text-text">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-fg-muted">{f.body}</p>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Principles ─────────────────────────────────────────────────────── */}
      <section id="principles" className="relative scroll-mt-20 border-t border-border/60 bg-deep/60 py-20 sm:py-24">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute left-[-8%] top-[20%] h-[380px] w-[380px] rounded-full bg-emerald/[0.07] blur-[110px]" />
        </div>
        <div className="relative mx-auto max-w-6xl px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald">Built on intent</p>
            <h2 className="mt-3 font-manrope text-3xl font-bold tracking-tight text-text sm:text-4xl">
              Software that respects your attention
            </h2>
            <p className="mt-4 text-base leading-relaxed text-secondary">
              Gesto is deliberately plain about what it does and how. These are commitments, not marketing lines — each one
              is enforced by the way the app is built.
            </p>
          </Reveal>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRINCIPLES.map((p, i) => {
              const Icon = p.icon;
              return (
                <Reveal key={p.title} delay={(i % 3) * 0.07}>
                  <div className="flex h-full gap-4 rounded-2xl border border-border/80 bg-surface/50 p-5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald/10 text-emerald">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-manrope text-base font-semibold text-text">{p.title}</h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{p.body}</p>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── How it works ───────────────────────────────────────────────────── */}
      <section id="how" className="relative scroll-mt-20 border-t border-border/60 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald">How it works</p>
            <h2 className="mt-3 font-manrope text-3xl font-bold tracking-tight text-text sm:text-4xl">
              From scattered to intentional in three steps
            </h2>
          </Reveal>
          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <Reveal key={s.n} delay={i * 0.08}>
                <div className="relative h-full overflow-hidden rounded-2xl border border-border bg-surface/60 p-6">
                  <span className="font-mono text-xs font-semibold tracking-[0.2em] text-emerald">{s.n}</span>
                  <h3 className="mt-3 font-manrope text-xl font-semibold text-text">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">{s.body}</p>
                  <span aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-emerald/[0.08] blur-2xl" />
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal delay={0.1}>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 rounded-2xl border border-border/70 bg-surface/40 px-6 py-4 text-xs text-fg-muted">
              <span className="inline-flex items-center gap-2">
                <Clock className="h-4 w-4 text-emerald" aria-hidden="true" /> Timezone-aware calendar
              </span>
              <span className="inline-flex items-center gap-2">
                <WifiOff className="h-4 w-4 text-emerald" aria-hidden="true" /> Queued offline edits
              </span>
              <span className="inline-flex items-center gap-2">
                <Lock className="h-4 w-4 text-emerald" aria-hidden="true" /> Per-account isolation
              </span>
              <span className="inline-flex items-center gap-2">
                <Download className="h-4 w-4 text-emerald" aria-hidden="true" /> Full JSON export
              </span>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── CTA ────────────────────────────────────────────────────────────── */}
      <section className="relative border-t border-border/60 py-20">
        <div className="mx-auto max-w-4xl px-5">
          <Reveal>
            <div className="glass-elevated relative overflow-hidden rounded-3xl px-6 py-12 text-center sm:px-12 sm:py-14">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                <div className="absolute -top-28 left-1/2 h-72 w-[520px] -translate-x-1/2 rounded-full bg-emerald/20 blur-[90px]" />
                <div className="absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-emerald/70 to-transparent" />
              </div>
              <div className="relative">
                <LogoMark className="mx-auto h-11 w-11 rounded-xl shadow-[0_0_36px_-6px_var(--color-glow)]" />
                <h2 className="mt-5 font-manrope text-3xl font-bold tracking-tight text-text sm:text-4xl">
                  Ready to move with intent?
                </h2>
                <p className="mx-auto mt-3 max-w-lg text-base leading-relaxed text-secondary">
                  Create your account in under a minute. Your workspace starts empty — and every number you see afterwards
                  will be yours.
                </p>
                <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                  <Link
                    href="/auth/register"
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald px-6 text-base font-semibold text-obsidian no-underline shadow-[0_0_44px_-10px_var(--color-glow)] transition-colors hover:bg-mint sm:w-auto"
                  >
                    Create your account
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/auth/login"
                    className="inline-flex h-12 w-full items-center justify-center rounded-xl border border-emerald/30 px-6 text-base font-medium text-text no-underline transition-colors hover:bg-emerald/10 sm:w-auto"
                  >
                    I already have an account
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── Footer ─────────────────────────────────────────────────────────── */}
      <footer className="border-t border-border/60 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-5 px-5 text-center sm:flex-row sm:text-left">
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-3">
            <LogoMark className="h-7 w-7 rounded-lg" />
            <div>
              <p className="font-manrope text-sm font-bold text-text">Gesto</p>
              <p className="text-xs text-fg-muted">Plan with purpose. Move with intent.</p>
            </div>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-fg-muted">
            <a href="#features" className="no-underline transition-colors hover:text-text">
              Features
            </a>
            <a href="#principles" className="no-underline transition-colors hover:text-text">
              Principles
            </a>
            <Link href="/auth/login" className="no-underline transition-colors hover:text-text">
              Sign in
            </Link>
            <Link href="/auth/register" className="no-underline transition-colors hover:text-text">
              Create account
            </Link>
          </nav>
          <p className="text-xs text-fg-subtle">© {new Date().getFullYear()} Gesto. Built with intent.</p>
        </div>
      </footer>
    </div>
  );
}
