"use client";

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState } from "react";
import { Check, Flame, Share2 } from "lucide-react";

// Three.js is isolated in its own chunk and never rendered on the server.
const HeroScene = dynamic(() => import("./hero-scene").then((m) => m.HeroScene), { ssr: false });

export function HeroVisual() {
  const holderRef = useRef<HTMLDivElement | null>(null);
  const [mountScene, setMountScene] = useState(false);
  const [inView, setInView] = useState(true);
  const [failed, setFailed] = useState(false);

  // Wait until the browser is idle before downloading the 3D scene.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Respect data-saving visitors: keep the lightweight CSS visual only.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    let idleHandle: number | undefined;
    let timeoutHandle: number | undefined;
    const start = () => setMountScene(true);
    if (typeof window.requestIdleCallback === "function") {
      idleHandle = window.requestIdleCallback(start, { timeout: 1500 });
    } else {
      timeoutHandle = window.setTimeout(start, 350);
    }
    return () => {
      if (idleHandle !== undefined && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleHandle);
      if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
    };
  }, []);

  // Keep the scene mounted but cheap when scrolled out of view.
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? true), { threshold: 0.01 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={holderRef}
      className="relative mx-auto aspect-square w-full max-w-[560px] select-none"
      aria-hidden="true"
      data-testid="hero-visual"
    >
      {/* CSS fallback / backdrop: visible when WebGL or motion is unavailable, and behind the canvas otherwise */}
      <div className="absolute inset-0 overflow-hidden rounded-[2.5rem]">
        <div className="absolute inset-[8%] rounded-full bg-[radial-gradient(circle_at_38%_32%,rgba(140,255,176,0.55),rgba(0,230,118,0.20)_42%,rgba(5,8,6,0)_70%)] blur-2xl" />
        <div className="absolute left-1/2 top-1/2 h-[44%] w-[44%] -translate-x-1/2 -translate-y-1/2 rounded-[28%] border border-emerald/40 bg-[linear-gradient(135deg,rgba(0,230,118,0.55),rgba(10,30,22,0.9))] shadow-[0_0_120px_-10px_rgba(0,230,118,0.55),inset_0_0_60px_rgba(140,255,176,0.25)] [transform:translate(-50%,-50%)_rotate(18deg)] motion-safe:animate-[gesto-float_9s_ease-in-out_infinite]" />
        <div className="absolute left-1/2 top-1/2 h-[62%] w-[62%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald/20 [transform:translate(-50%,-50%)_rotate(-24deg)_scaleY(0.42)]" />
        <div className="absolute left-1/2 top-1/2 h-[74%] w-[74%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-mint/15 [transform:translate(-50%,-50%)_rotate(36deg)_scaleY(0.5)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_45%,var(--color-obsidian)_82%)]" />
      </div>

      {/* Lazy Three.js layer (hidden entirely when failed/unmounted) */}
      {mountScene && !failed && inView ? (
        <div className="absolute inset-0 [mask-image:radial-gradient(circle_at_50%_50%,black_60%,transparent_92%)]">
          <SceneBoundary onError={() => setFailed(true)}>
            <HeroScene />
          </SceneBoundary>
        </div>
      ) : null}

      {/* Floating glass cards previewing the product surfaces */}
      <div className="absolute left-0 top-[10%] w-[190px] -translate-x-1 sm:-translate-x-4">
        <div className="glass-elevated rounded-2xl p-3.5 motion-safe:animate-[gesto-float-a_7s_ease-in-out_infinite]">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald/15 text-emerald">
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-text">Draft launch brief</p>
              <p className="text-[10px] text-fg-muted">Today · High priority</p>
            </div>
          </div>
        </div>
      </div>
      <div className="absolute right-0 top-[22%] w-[180px] translate-x-1 sm:translate-x-4">
        <div className="glass-elevated rounded-2xl p-3.5 motion-safe:animate-[gesto-float-b_8s_ease-in-out_infinite]">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber/15 text-amber">
              <Flame className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-text">Morning run</p>
              <p className="text-[10px] text-fg-muted">Logged today</p>
            </div>
          </div>
          <div className="mt-2.5 flex gap-1">
            {[1, 1, 1, 1, 0, 1, 1].map((on, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${on ? "bg-emerald" : "bg-elevated"}`} />
            ))}
          </div>
        </div>
      </div>
      <div className="absolute bottom-[9%] right-[4%] w-[196px]">
        <div className="glass-elevated rounded-2xl p-3.5 motion-safe:animate-[gesto-float-a_9s_ease-in-out_infinite]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-text">
              <Share2 className="h-3.5 w-3.5 text-emerald" /> Portfolio refresh
            </span>
            <span className="text-[11px] font-semibold text-emerald">68%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated">
            <div className="h-full w-[68%] rounded-full bg-gradient-to-r from-emerald to-mint" />
          </div>
          <p className="mt-1.5 text-[10px] text-fg-muted">Milestones · Goal</p>
        </div>
      </div>
      <div className="absolute bottom-[24%] left-[2%] w-[150px]">
        <div className="glass-elevated rounded-2xl px-3.5 py-3 motion-safe:animate-[gesto-float-b_7.5s_ease-in-out_infinite]">
          <p className="text-[10px] font-medium uppercase tracking-wider text-fg-muted">Next up</p>
          <p className="mt-0.5 text-[11px] font-semibold text-text">Design review</p>
          <p className="text-[10px] text-emerald">09:30 – 10:15</p>
        </div>
      </div>
    </div>
  );
}

/** Tiny error boundary so a runtime failure in the 3D scene silently falls back to the CSS visual. */
class SceneBoundary extends Component<{ children: React.ReactNode; onError: () => void }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return <div className="absolute inset-0">{this.props.children}</div>;
  }
}
