"use client";
import { AnimatePresence, LayoutGroup, motion, MotionConfig, useReducedMotion } from "motion/react";
import { AskPip, PipCopilot } from "@/components/ui/AskPip";
import { Header } from "@/components/ui/Header";
import { JourneyRail } from "@/components/ui/JourneyRail";
import { PassSheet } from "@/components/ui/PassSheet";
import { Toast } from "@/components/ui/Toast";
import { PipAvatar } from "@/components/graphics/PipAvatar";
import { Brief } from "@/components/stages/Brief";
import { Search } from "@/components/stages/Search";
import { Jobs } from "@/components/stages/Jobs";
import { AnalysisStage } from "@/components/stages/Analysis";
import { Prepare } from "@/components/stages/Prepare";
import { Projects } from "@/components/stages/Projects";
import { CvBuilder } from "@/components/stages/Cv";
import { Interview } from "@/components/stages/Interview";
import { Apply } from "@/components/stages/Apply";
import { NextBatch } from "@/components/stages/NextBatch";
import { spring } from "@/lib/motion";
import { PipProvider, usePip } from "@/lib/store";
import type { Stage } from "@/lib/types";

const STAGES: Record<Stage, () => React.ReactNode> = {
  brief: Brief, search: Search, jobs: Jobs, analysis: AnalysisStage, prepare: Prepare,
  projects: Projects, cv: CvBuilder, interview: Interview, apply: Apply,
};

function Journey() {
  const { state, error } = usePip();
  const reduce = useReducedMotion();
  if (!state) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: "50vh", gap: 16, textAlign: "center" }} role="status">
        <PipAvatar mood="thinking" size={72} />
        <p className="sub">{error ? `Pip's server isn't reachable yet (${error}).` : "Waking Pip up…"}</p>
      </div>
    );
  }
  const Comp = STAGES[state.stage] ?? Brief;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={state.stage} onAnimationStart={() => window.scrollTo({ top: 0 })}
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
      <PipProvider>
        <PipCopilot>
          <LayoutGroup>
            <div className="shell">
              <Header />
              <div className="body">
                <JourneyRail />
                <main className="main" id="main"><NextBatch /><Journey /></main>
              </div>
            </div>
            <AskPip />
          </LayoutGroup>
          <PassSheet />
          <Toast />
        </PipCopilot>
      </PipProvider>
    </MotionConfig>
  );
}
