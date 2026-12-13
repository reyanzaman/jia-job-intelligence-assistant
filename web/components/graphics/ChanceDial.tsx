"use client";
import { motion, useReducedMotion } from "motion/react";
import { CountUp } from "../ui/CountUp";

/** Half-dial for an interview-callback chance estimate (scale tops out at 50%; chance.py caps estimates at 45%). */
export function ChanceDial({ value, label, tone = "brand", range, layoutId }: { value: number; label: string; tone?: "brand" | "mint" | "muted"; range?: [number, number]; layoutId?: string }) {
  const reduce = useReducedMotion();
  const max = 50, v = Math.max(0, Math.min(max, value)) / max;
  const L = Math.PI * 70;
  const color = tone === "mint" ? "var(--mint)" : tone === "muted" ? "var(--faint)" : "var(--brand)";
  return (
    <motion.div layoutId={layoutId} style={{ display: "grid", justifyItems: "center", gap: 4, width: "100%", maxWidth: 200 }}>
      <svg viewBox="0 0 170 100" width="100%" role="img" aria-label={`${label}: about ${value}% estimated chance of an interview callback`}>
        <path d="M15 90 A70 70 0 0 1 155 90" fill="none" stroke="var(--bg-2)" strokeWidth="14" strokeLinecap="round" />
        <motion.path d="M15 90 A70 70 0 0 1 155 90" fill="none" stroke={color} strokeWidth="14" strokeLinecap="round"
          strokeDasharray={L} initial={{ strokeDashoffset: L }} animate={{ strokeDashoffset: L * (1 - v) }}
          transition={reduce ? { duration: 0.2 } : { type: "spring", bounce: 0, duration: 1.3 }} />
      </svg>
      <div style={{ marginTop: -44, textAlign: "center" }}>
        <CountUp to={value} suffix="%" className="h3" />
        <div className="small" style={{ fontWeight: 600 }}>{label}</div>
        {range && <div className="tiny num">about {range[0]}–{range[1]}%</div>}
      </div>
    </motion.div>
  );
}
