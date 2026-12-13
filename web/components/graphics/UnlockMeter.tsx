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
  const lifted = u.lift.filter((l) => l.after > l.before);
  const shown = u.examples.slice(0, 4);
  const lift = u.lift.slice(0, 3);
  return (
    <section className="um" aria-label="What this project unlocks">
      <div className="um-head">
        <p className="um-line">
          {done ? "This project took you from " : "You qualify for "}
          <b className="num">{u.now}</b>{done ? "" : " internships now"}
          <Icon name="arrow" size={16} className="um-arrow" />
          <b className={`num ${u.gained ? "um-after" : ""}`}><CountUp to={u.after} duration={1.4} /></b>{" "}
          {done ? "listings" : "after this project"}
        </p>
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
        <span>{u.total} listings Pip found{per > 1 ? ` · 1 dot = ${per}` : ""}</span>
      </p>

      {(u.new_skills.length > 0 || u.proves.length > 0) && (
        <div className="um-group">
          <span className="um-label">Skills it adds</span>
          <div className="chips" style={{ gap: 4 }}>
            {u.new_skills.map((s) => <span key={s} className="pill brand" title="New on your profile"><Icon name="plus" size={12} />{s}</span>)}
            {u.proves.map((s) => <span key={s} className="pill have" title="Turns “listed” into public proof"><Icon name="check" size={12} />{s}</span>)}
          </div>
        </div>
      )}

      {shown.length > 0 ? (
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
      ) : (
        <div className="note-box over" role="note">
          <Icon name="info" size={16} />
          <span>
            Honest answer: on its own, this project doesn&apos;t open any new listings in your search.
            {(u.proves.length > 0 || lifted.length > 0) && " Here is what it improves instead."}
          </span>
        </div>
      )}

      {lift.length > 0 && (
        <div className="um-group">
          <span className="um-label">Callback chance for your jobs</span>
          <ul className="um-lift">
            {lift.map((l) => {
              const top = Math.max(1, ...lift.map((x) => x.after));
              const up = Math.round((l.after - l.before) * 10) / 10;
              return (
                <li key={l.id}>
                  <span className="um-co"><b>{l.company}</b><span className="tiny">{l.title}</span></span>
                  <span className="um-bars" aria-hidden>
                    <i className="before" style={{ width: `${(l.before / top) * 100}%` }} />
                    <motion.i className="after" initial={reduce ? false : { width: `${(l.before / top) * 100}%` }}
                      animate={{ width: `${(l.after / top) * 100}%` }} transition={{ duration: reduce ? 0 : 1, delay: reduce ? 0 : 0.6, ease: [0.16, 1, 0.3, 1] }} />
                  </span>
                  <span className="um-pct num">
                    {l.before}% <Icon name="arrow" size={12} className="um-arrow" /> <b>{l.after}%</b>
                    <span className={`tiny ${up > 0 ? "um-up" : ""}`}>{up > 0 ? ` +${up} pts` : " no change"}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
