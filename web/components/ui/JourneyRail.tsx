"use client";
import { motion } from "motion/react";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Stage } from "@/lib/types";

export const JOURNEY: { stage: Stage; label: string }[] = [
  { stage: "brief", label: "Brief" },
  { stage: "jobs", label: "Jobs" },
  { stage: "analysis", label: "Skills" },
  { stage: "decide", label: "Apply or prepare" },
  { stage: "prepare", label: "Prepare" },
  { stage: "projects", label: "Projects" },
  { stage: "cv", label: "CV" },
  { stage: "interview", label: "Interview" },
  { stage: "apply", label: "Apply" },
];

/** Where a server stage sits on the 9-step rail ("search" belongs to Jobs). */
export const railIndex = (s: Stage) => Math.max(0, JOURNEY.findIndex((j) => j.stage === (s === "search" ? "jobs" : s)));

export function JourneyRail() {
  const { state, go } = useJia();
  const cur = railIndex(state?.stage ?? "brief");
  // A stage is reachable when its data exists (or it's not later than the furthest point reached).
  const reached = (i: number) => {
    if (!state) return i === 0;
    const has: Record<string, boolean> = {
      brief: true, jobs: state.jobs.length > 0 || state.stage === "search", analysis: !!state.analysis, decide: !!state.analysis,
      prepare: Object.keys(state.plan ?? {}).length > 0, projects: state.projects.length > 0 || Object.keys(state.plan ?? {}).length > 0,
      cv: Object.keys(state.plan ?? {}).length > 0, interview: Object.keys(state.plan ?? {}).length > 0, apply: Object.keys(state.plan ?? {}).length > 0,
    };
    return i <= cur || has[JOURNEY[i].stage];
  };
  return (
    <nav className="rail" aria-label="Your journey">
      <div className="rail-title">Your journey</div>
      <ol>
        <span className="line" aria-hidden><motion.i initial={false} animate={{ height: `${(cur / (JOURNEY.length - 1)) * 100}%` }} transition={spring} /></span>
        {JOURNEY.map((j, i) => {
          const on = i === cur, ok = reached(i);
          return (
            <li key={j.stage}>
              <button aria-current={on ? "step" : undefined} disabled={!ok}
                onClick={() => ok && !on && go(j.stage)}>
                {on && <motion.span layoutId="rail-pill" className="pill" transition={spring} />}
                <span className={`n ${on ? "cur" : i < cur ? "done" : ""}`}>{i < cur ? "✓" : i + 1}</span>
                <span className="lbl">{j.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
