"use client";
import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";
import type { Mood } from "@/lib/store";

const BADGE: Record<Mood, string> = { idle: "var(--mint)", thinking: "var(--amber)", listening: "var(--red)", speaking: "var(--brand)" };

/** Jia, the v1 mascot, with idle / thinking / listening / speaking states.
 *  badge: a small status dot at the bottom-right, ringed with the page colour (pulses while Jia works). */
export function PipAvatar({ mood = "idle", size = 40, amp = 0, badge }: { mood?: Mood; size?: number; amp?: number; badge?: boolean }) {
  const g = useId().replace(/:/g, "");
  const reduce = useReducedMotion();
  const loop = (d: number) => ({ duration: d, repeat: Infinity, ease: "easeInOut" as const });
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`Jia is ${mood === "idle" ? "ready" : mood}`} style={{ overflow: "visible", flex: "none" }}>
      <defs>
        <radialGradient id={g} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#8f84ff" /><stop offset=".55" stopColor="#5848e0" /><stop offset="1" stopColor="#3a2bb8" />
        </radialGradient>
      </defs>
      {mood === "listening" && !reduce && (
        <motion.circle cx="32" cy="32" r="28" fill="none" stroke="#c4303c" strokeWidth="2"
          initial={{ scale: 0.9, opacity: 0.8 }} animate={{ scale: 1.25, opacity: 0 }} transition={{ duration: 1.3, repeat: Infinity }} style={{ originX: "50%", originY: "50%" }} />
      )}
      <motion.g style={{ originX: "32px", originY: "32px" }}
        animate={mood === "speaking" && !reduce ? { scale: [1, 1.06 + amp * 0.1, 1] } : mood === "idle" && !reduce ? { y: [0, -1.5, 0] } : { scale: 1, y: 0 }}
        transition={mood === "speaking" ? loop(0.35) : loop(3.2)}>
        <circle cx="32" cy="32" r="26" fill={`url(#${g})`} />
        <ellipse cx="25" cy="21" rx="9" ry="5" fill="#fff" opacity=".18" />
        <motion.g style={{ originX: "32px", originY: "30px" }} animate={reduce ? undefined : mood === "thinking" ? { x: [-2, 2, -2] } : { scaleY: [1, 1, 0.1, 1] }}
          transition={mood === "thinking" ? loop(2.4) : { duration: 5.5, repeat: Infinity, times: [0, 0.94, 0.97, 1] }}>
          <ellipse cx="24.5" cy="30" rx="3.4" ry="4.6" fill="#fff" />
          <ellipse cx="39.5" cy="30" rx="3.4" ry="4.6" fill="#fff" />
        </motion.g>
        {mood === "speaking"
          ? <motion.ellipse cx="32" cy="41.5" rx="5" fill="#fff" animate={reduce ? { ry: 2 } : { ry: [1.2, 3.2, 1.2] }} transition={loop(0.3)} />
          : <path d="M26.5 40.5q5.5 4.2 11 0" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" />}
        <circle cx="19" cy="38" r="2.6" fill="#ff9fb6" opacity=".55" />
        <circle cx="45" cy="38" r="2.6" fill="#ff9fb6" opacity=".55" />
      </motion.g>
      {badge && (
        <g aria-hidden>
          {mood !== "idle" && !reduce && (
            <motion.circle cx="53" cy="53" r="7" fill={BADGE[mood]} initial={{ scale: 1, opacity: 0.6 }} animate={{ scale: 1.9, opacity: 0 }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }} style={{ originX: "53px", originY: "53px" }} />
          )}
          <circle cx="53" cy="53" r="8.5" fill="var(--bg)" />
          <motion.circle cx="53" cy="53" r="6" initial={false} animate={{ fill: BADGE[mood] }} transition={{ duration: 0.3 }} />
        </g>
      )}
    </svg>
  );
}
