"use client";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Batch } from "@/lib/types";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import "@/app/styles/jobs.css";

/** Batch progress: one segment per batch of 15 (done, current, waiting). */
export function BatchStrip({ b, children }: { b: Batch; children?: React.ReactNode }) {
  return (
    <div className="batch-strip" role="group" aria-label={`Batch ${b.n} of ${b.of}`}>
      <span className="segs" aria-hidden>{Array.from({ length: b.of }, (_, i) => <i key={i} className={i < b.n - 1 || (i === b.n - 1 && !b.unplanned) ? "done" : i === b.n - 1 ? "now" : ""} />)}</span>
      <span className="txt"><b>Batch {b.n} of {b.of}.</b> {b.left ? `${b.left} picked job${b.left === 1 ? "" : "s"} still waiting. Jia analyses ${b.size} at a time for sharper results.` : "Every job you picked is analysed."}</span>
      {children}
    </div>
  );
}

/** "Analyse the next 15 (25 left)": shown once the current batch has a plan and picked jobs are still waiting. */
export function NextBatch({ inline = false }: { inline?: boolean }) {
  const { state, act, pending } = useJia();
  const [hidden, setHidden] = useState("");  // "Later" hides it until the stage changes
  const [busy, setBusy] = useState(false);
  const b = state?.batch;
  const show = !!state && !!b && b.left > 0 && b.unplanned === 0 && (inline || !["brief", "search", "jobs", "analysis", "decide"].includes(state.stage)) && hidden !== state.stage;
  const next = Math.min(b?.size ?? 15, b?.left ?? 0);
  const go = async () => { setBusy(true); await act(() => api.nextBatch()); setBusy(false); };
  return (
    <AnimatePresence initial={false}>
      {show && b && (
        <motion.div key="next" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={spring}
          style={inline ? undefined : { marginBottom: "var(--s5)" }}>
          <BatchStrip b={b}>
            <div className="row tight">
              {!inline && <Button size="sm" variant="ghost" onClick={() => setHidden(state!.stage)}>Later</Button>}
              <Button size="sm" variant="primary" onClick={go} disabled={pending} loading={busy} loadingLabel={`Analysing ${next}…`}>
                Analyse the next {next} ({b.left} left)<Icon name="arrow" />
              </Button>
            </div>
          </BatchStrip>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
