"use client";
import { motion, useReducedMotion } from "motion/react";

/** The four seats. Names come from the course (random, local to the user's country); these are fallbacks. */
export const CAST = [
  { id: "maya", title: "Counsellor", name: "Maya", role: "Teacher", color: "#5848e0" },
  { id: "arif", title: "Candidate", name: "Arif", role: "Confident", color: "#0b8c5e" },
  { id: "lin", title: "Candidate", name: "Lin", role: "Careful", color: "#a86400" },
  { id: "sam", title: "Reviewer", name: "Sam", role: "Reviewer", color: "#0a72c9" },
] as const;
export type CastNames = Partial<Record<(typeof CAST)[number]["id"], string>>;
const nameOf = (c: (typeof CAST)[number], names?: CastNames) => names?.[c.id] || c.name;
/** "Counsellor Nurul Aisyah": a seat's title and its course name. */
export const castName = (id: string, names?: CastNames) => {
  const c = CAST.find((x) => x.id === id);
  return c ? `${c.title} ${nameOf(c, names)}` : "";
};

/** A classroom stage with a board and four seats; the speaker's seat pulses. */
export type CastFaces = Partial<Record<(typeof CAST)[number]["id"], { face?: string }>>;
export function Classroom({ speaking, you = true, names, faces }: { speaking?: string | null; you?: boolean; names?: CastNames; faces?: CastFaces }) {
  const reduce = useReducedMotion();
  const seats = [{ x: 60, y: 150 }, { x: 140, y: 168 }, { x: 260, y: 168 }, { x: 340, y: 150 }];
  return (
    <svg viewBox="0 0 400 230" width="100%" role="img" aria-label={`Classroom: ${CAST.map((c) => castName(c.id, names)).join(", ")}${speaking ? `; ${castName(speaking, names)} is speaking` : ""}`}>
      <rect x="110" y="14" width="180" height="92" rx="10" fill="var(--panel)" stroke="var(--line-2)" />
      <rect x="124" y="28" width="80" height="8" rx="4" fill="var(--brand)" opacity=".8" />
      {[46, 60, 74].map((y, i) => <motion.rect key={y} x="124" y={y} height="6" rx="3" fill="var(--line-2)" initial={{ width: 0 }} animate={{ width: [110, 140, 90][i] }} transition={{ duration: 0.8, delay: 0.3 + i * 0.2 }} />)}
      <rect x="240" y="40" width="36" height="46" rx="6" fill="var(--brand-soft)" />
      <motion.path d="M246 78 L254 62 L262 70 L270 50" stroke="var(--brand)" strokeWidth="2.5" fill="none" strokeLinecap="round"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, delay: 0.6 }} />
      <rect x="20" y="206" width="360" height="6" rx="3" fill="var(--line)" />
      {CAST.map((c, i) => {
        const s = seats[i], on = speaking === c.id, n = nameOf(c, names);
        return (
          <g key={c.id}>
            {on && !reduce && (
              <motion.circle cx={s.x} cy={s.y} r="26" fill="none" stroke={c.color} strokeWidth="3"
                animate={{ r: [24, 36], opacity: [0.7, 0] }} transition={{ duration: 1.1, repeat: Infinity }} />
            )}
            <motion.g animate={on && !reduce ? { y: [0, -4, 0] } : { y: 0 }} transition={{ duration: 0.6, repeat: on ? Infinity : 0 }}>
              <circle cx={s.x} cy={s.y} r="24" fill={c.color} opacity={speaking && !on ? 0.45 : 1} />
              {faces?.[c.id]?.face ? (
                <g opacity={speaking && !on ? 0.55 : 1}>
                  <clipPath id={`seat-${c.id}`}><circle cx={s.x} cy={s.y} r="22" /></clipPath>
                  <image href={faces[c.id]!.face} x={s.x - 22} y={s.y - 22} width="44" height="44" clipPath={`url(#seat-${c.id})`} preserveAspectRatio="xMidYMid slice" />
                </g>
              ) : <text x={s.x} y={s.y + 6} textAnchor="middle" fontSize="18" fontWeight="800" fill="#fff">{n.charAt(0).toUpperCase()}</text>}
            </motion.g>
            <text x={s.x} y={s.y + 44} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink-2)">{n.split(" ")[0].slice(0, 12)}</text>
          </g>
        );
      })}
      {you && (
        <g>
          <circle cx="200" cy="186" r="14" fill="var(--ink)" />
          <text x="200" y="191" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--bg)">You</text>
        </g>
      )}
    </svg>
  );
}
