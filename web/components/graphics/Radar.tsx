"use client";
import { motion, useReducedMotion } from "motion/react";

/** Skill radar on a 0–1 scale (labels ~14px at the default size): what the selected jobs need vs how strongly your evidence shows each skill. */
export function Radar({ data, size = 440 }: { data: { skill: string; you: number; need: number; basis?: string }[]; size?: number }) {
  const reduce = useReducedMotion();
  const n = Math.max(3, data.length);
  const items = data.length >= 3 ? data : [...data, ...Array.from({ length: 3 - data.length }, () => ({ skill: "", you: 0, need: 0, basis: "" }))];
  const C = 150, R = 100;
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [C + Math.cos(a) * R * v, C + Math.sin(a) * R * v] as const;
  };
  const poly = (k: "you" | "need") => items.map((d, i) => pt(i, Math.max(0.04, Math.min(1, d[k]))).join(",")).join(" ");
  const zero = items.map((_, i) => pt(i, 0.01).join(",")).join(" ");
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <svg viewBox="-100 -10 500 320" width={size} height={size * 320 / 500} style={{ maxWidth: "100%", height: "auto" }} role="img"
      aria-label={`Skill radar: ${data.map((d) => `${d.skill}: jobs need ${pct(d.need)}, you ${pct(d.you)}${d.basis ? ` (${d.basis})` : ""}`).join("; ")}`}>
      {[1 / 3, 2 / 3, 1].map((l) => <polygon key={l} points={items.map((_, i) => pt(i, l).join(",")).join(" ")} fill="none" stroke="var(--line-2)" />)}
      {items.map((_, i) => { const [x, y] = pt(i, 1); return <line key={i} x1={C} y1={C} x2={x} y2={y} stroke="var(--line)" />; })}
      <motion.polygon fill="var(--amber)" fillOpacity=".14" stroke="var(--amber)" strokeWidth="2" strokeDasharray="5 4"
        initial={{ points: zero }} animate={{ points: poly("need") }} transition={reduce ? { duration: 0.2 } : { type: "spring", bounce: 0.15, duration: 1 }} />
      <motion.polygon fill="var(--brand)" fillOpacity=".28" stroke="var(--brand)" strokeWidth="2.5"
        initial={{ points: zero }} animate={{ points: poly("you") }} transition={reduce ? { duration: 0.2 } : { type: "spring", bounce: 0.15, duration: 1, delay: 0.25 }} />
      {items.map((d, i) => {
        const [x, y] = pt(i, 1.18);
        return d.skill ? (
          <text key={i} x={x} y={y} textAnchor={x < C - 10 ? "end" : x > C + 10 ? "start" : "middle"} dominantBaseline="middle" fontSize="15" fontWeight="600" fill="var(--ink-2)">
            <title>{`${d.skill}: jobs need ${pct(d.need)}, you ${pct(d.you)}${d.basis ? ` (${d.basis})` : ""}`}</title>
            {d.skill.length > 16 ? d.skill.slice(0, 15) + "…" : d.skill}
          </text>
        ) : null;
      })}
    </svg>
  );
}
