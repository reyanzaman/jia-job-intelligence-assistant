"use client";
import { useState } from "react";
import { PipAvatar } from "../graphics/PipAvatar";
import { api } from "@/lib/api";
import { usePip } from "@/lib/store";
import { ActivityButton } from "./ActivityPanel";
import { Button } from "./Button";
import { ThemeToggle } from "./Controls";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

export function Header() {
  const { state, mood, act, startOver } = usePip();
  const [resetting, setResetting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const label = { idle: "Ready", thinking: "Working…", listening: "Listening…", speaking: "Speaking" }[mood];
  const spend = state?.spend_usd ?? 0;
  const reset = async () => {
    setResetting(true);
    await act(() => api.resetCost(), { quiet: true });
    setResetting(false);
  };
  const fresh = async () => {
    setRestarting(true);
    const ok = await startOver();  // on success the app remounts, so this component is gone
    if (!ok) { setRestarting(false); setAsking(false); }
  };
  const started = !!state && (state.stage !== "brief" || state.profile.skills.length > 0);
  return (
    <header className="header">
      <div className="brand">
        <PipAvatar mood={mood} size={40} badge />
        <div style={{ minWidth: 0 }}>
          <b>Jia</b>
          <small aria-live="polite">{label} · Job Intelligence Assistant</small>
        </div>
      </div>
      <div className="meta">
        {state?.model && <span className="chip-meta hide-sm" title="AI model in use"><span className="dot" aria-hidden />{state.model}</span>}
        <ActivityButton />
        <span className="chip-meta num cost" title="AI cost of this session (since the last reset)">
          ${spend.toFixed(3)}<span className="hide-sm">&nbsp;this session</span>
          <button type="button" className="cost-reset" onClick={reset} disabled={resetting || !state || spend === 0}
            aria-label="Reset cost: start this session's AI cost and its limit from zero" title="Reset cost (the overall demo cap still applies)">
            {resetting ? <span className="spin" aria-hidden /> : <Icon name="reset" size={14} />}<span className="hide-sm">Reset cost</span>
          </button>
        </span>
        <Button size="sm" variant="ghost" className="start-over" onClick={() => setAsking(true)} disabled={!state}
          aria-label="Start over with a new student" title="Start over: clears this student's data and begins a new brief">
          <Icon name="back" size={16} /><span className="hide-sm">Start over</span>
        </Button>
        <ThemeToggle />
      </div>
      <Sheet open={asking} onClose={restarting ? undefined : () => setAsking(false)} title="Start over?">
        <div className="stack">
          <p className="small">
            {started ? "Jia forgets this student: the brief, jobs, analysis, CV edits, interview results and chat. " : "Jia starts a fresh, empty session. "}
            You go back to step 1 with a new session. Your passcode stays, and files you downloaded stay on your device.
          </p>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={restarting}>Keep going</Button>
            <Button variant="danger" onClick={fresh} loading={restarting} loadingLabel="Starting fresh…">
              <Icon name="reset" size={16} />Start over
            </Button>
          </div>
        </div>
      </Sheet>
    </header>
  );
}
