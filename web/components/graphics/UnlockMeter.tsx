"use client";
import { motion, useReducedMotion } from "motion/react";
import type { Unlock } from "@/lib/types";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { Logo } from "../stages/Jobs";

const MAX_DOTS = 160;

/** The Unlock engine for one project: every dot is a real listing from the student's search (computed in code). */
export function UnlockMeter({ u, done }: { u: Unlock; done?: boolean }) {
  const reduce = useReducedMotion();
  const per = Math.max(1, Math.ceil(u.total / MAX_DOTS));
  const dots = Math.ceil(u.total / per);
  const nowDots = Math.ceil(u.now / per);
  const gainDots = Math.min(dots - nowDots, Math.ceil(u.gained / per));
  const pop = (i: number, delay = 0.5) => (reduce ? { initial: false as const } : {
    initial: { scale: 0, opacity: 0 }, animate: { scale: 1, opacity: 1 },
    transition: { type: "spring" as const, bounce: 0.45, duration: 0.5, delay: delay + Math.min(i * 0.05, 1.2) },
  });
  const shown = u.examples.slice(0, 4);
  const flat = !u.gained && !done; // nothing new opens: say so once, plainly, then show what it does add
  return (
    <section className="um" aria-label="What this project unlocks">
      <div className="um-head">
        {flat ? <p className="um-line">You qualify for <b className="num">{u.now}</b> of {u.total} internships now</p> : <p className="um-line">
          {done ? "This project took you from " : "You qualify for "}
          <b className="num">{u.now}</b>{done ? "" : " internships now"}
          <Icon name="arrow" size={16} className="um-arrow" />
          <b className={`num ${u.gained ? "um-after" : ""}`}><CountUp to={u.after} duration={1.4} /></b>{" "}
          {done ? "listings" : "after this project"}
        </p>}
        {u.gained > 0
          ? <span className="pill have um-gain">+{u.gained}{u.pct !== null && ` · +${u.pct}%`}</span>
          : <span className="pill neutral">No new listings</span>}
      </div>

      <div className="um-dots" role="img" aria-label={`${u.now} of ${u.total} listings now, ${u.after} after this project${per > 1 ? `; each dot is ${per} listings` : ""}`}>
        {Array.from({ length: dots }, (_, i) => {
          const kind = i < nowDots ? "now" : i < nowDots + gainDots ? "gain" : "rest";
          return kind === "gain"
            ? <motion.i key={i} className="gain" {...pop(i - nowDots)} />
            : <i key={i} className={kind} />;
        })}
      </div>
      <p className="tiny um-key">
        <span><i className="now" aria-hidden />Qualify now</span>
        <span><i className="gain" aria-hidden />Unlocked by this project</span>
        <span><i className="rest" aria-hidden />Not yet</span>
        <span>{u.total} listings JIA found{per > 1 ? ` · 1 dot = ${per}` : ""}</span>
      </p>

      {shown.length === 0 && (
        <div className="note-box over" role="note">
          <Icon name="info" size={16} />
          <span>
            <b>Honest answer:</b> on its own, this project doesn&apos;t open any new listings in your search.
            {(u.new_skills.length > 0 || u.proves.length > 0) && " It still turns the skills below into public proof an employer can check."}
          </span>
        </div>
      )}

      {(u.new_skills.length > 0 || u.proves.length > 0) && (
        <div className="um-group">
          <span className="um-label">{shown.length ? "Skills it adds" : "What it proves instead"}</span>
          <div className="chips" style={{ gap: 4 }}>
            {u.new_skills.map((s) => <span key={s} className="pill brand" title="New on your profile"><Icon name="plus" size={12} />{s}</span>)}
            {u.proves.map((s) => <span key={s} className="pill have" title="Turns “listed” into public proof"><Icon name="check" size={12} />{s}</span>)}
          </div>
        </div>
      )}

      {shown.length > 0 && (
        <div className="um-group">
          <span className="um-label">Opens up</span>
          <ul className="um-cos">
            {shown.map((e, i) => (
              <motion.li key={e.id} {...pop(i, 0.9)}>
                <span className="um-logo"><Logo job={e} size={22} /></span>
                <span className="um-co"><b>{e.company}</b><span className="tiny">{e.title}</span></span>
                {e.chosen && <span className="pill brand">Your pick</span>}
              </motion.li>
            ))}
          </ul>
          {u.gained > shown.length && <span className="tiny">and {u.gained - shown.length} more</span>}
        </div>
      )}

    </section>
  );
}
