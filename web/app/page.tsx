"use client";
import { AnimatePresence, LayoutGroup, motion, MotionConfig, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AskJia, JiaCopilot } from "@/components/ui/AskJia";
import { Header } from "@/components/ui/Header";
import { JourneyRail } from "@/components/ui/JourneyRail";
import { PassSheet } from "@/components/ui/PassSheet";
import { NetBanner } from "@/components/ui/NetBanner";
import { Toast } from "@/components/ui/Toast";
import { JiaAvatar } from "@/components/graphics/JiaAvatar";
import { Brief } from "@/components/stages/Brief";
import { MIN_SEARCH_MS, Search, SKIP_SEARCH } from "@/components/stages/Search";
import { Jobs } from "@/components/stages/Jobs";
import { AnalysisStage } from "@/components/stages/Analysis";
import { Decide } from "@/components/stages/Decide";
import { Prepare } from "@/components/stages/Prepare";
import { Projects } from "@/components/stages/Projects";
import { CvBuilder } from "@/components/stages/Cv";
import { Interview } from "@/components/stages/Interview";
import { Apply } from "@/components/stages/Apply";
import { NextBatch } from "@/components/stages/NextBatch";
import { spring } from "@/lib/motion";
import { JiaProvider, useJia } from "@/lib/store";
import type { Stage } from "@/lib/types";

const STAGES: Record<Stage, () => React.ReactNode> = {
  brief: Brief, search: Search, jobs: Jobs, analysis: AnalysisStage, decide: Decide, prepare: Prepare,
  projects: Projects, cv: CvBuilder, interview: Interview, apply: Apply,
};

/** The stage on screen: a search that finishes fast (cached results) stays up until MIN_SEARCH_MS have passed, so its
 *  lines can be read; "Show the jobs" (SKIP_SEARCH) or reduced motion moves on at once. Other changes show right away. */
function useShownStage(stage: Stage | undefined, reduce: boolean) {
  const [shown, setShown] = useState(stage);
  const since = useRef(0);
  useEffect(() => {
    if (stage === "search") since.current = Date.now();
    const wait = shown === "search" && stage === "jobs" && !reduce ? MIN_SEARCH_MS - (Date.now() - since.current) : 0;
    if (wait <= 0) { setShown(stage); return; }
    const go = () => setShown(stage);
    const t = setTimeout(go, wait);
    addEventListener(SKIP_SEARCH, go);
    return () => { clearTimeout(t); removeEventListener(SKIP_SEARCH, go); };
  }, [stage, reduce]); // eslint-disable-line react-hooks/exhaustive-deps -- `shown` is read, not watched
  return shown;
}

function Journey() {
  const { state, error } = useJia();
  const reduce = useReducedMotion();
  const stage = useShownStage(state?.stage, !!reduce);
  if (!state) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: "50vh", gap: 16, textAlign: "center" }} role="status">
        <JiaAvatar mood="thinking" size={72} />
        <p className="sub">{error ? `${error} JIA keeps trying on its own.` : "Waking JIA up…"}</p>
      </div>
    );
  }
  const Comp = STAGES[stage ?? state.stage] ?? Brief;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={stage ?? state.stage} onAnimationStart={() => window.scrollTo({ top: 0 })}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12 }}
        transition={reduce ? { duration: 0.2 } : spring}>
        <Comp />
      </motion.div>
    </AnimatePresence>
  );
}

export default function Page() {
  return (
    <MotionConfig reducedMotion="user">
      <JiaProvider>
        <JiaCopilot>
          <LayoutGroup>
            <div className="shell">
              <Header />
              <div className="body">
                <JourneyRail />
                <main className="main" id="main"><NextBatch /><Journey /></main>
              </div>
            </div>
            <AskJia />
          </LayoutGroup>
          <PassSheet />
          <Toast />
          <NetBanner />
        </JiaCopilot>
      </JiaProvider>
    </MotionConfig>
  );
}
