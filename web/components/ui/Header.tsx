"use client";
import { useEffect, useState } from "react";
import { JiaAvatar } from "../graphics/JiaAvatar";
import { api, type ApiKey } from "@/lib/api";
import { useJia } from "@/lib/store";
import { ActivityButton } from "./ActivityPanel";
import { Button } from "./Button";
import { ThemeToggle } from "./Controls";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

export function Header() {
  const { state, mood, startOver } = useJia();
  const [asking, setAsking] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [settings, setSettings] = useState(false);
  const label = { idle: "Ready", thinking: "Working…", listening: "Listening…", speaking: "Speaking" }[mood];
  const spend = state?.spend_usd ?? 0;
  const fresh = async () => {
    setRestarting(true);
    const ok = await startOver();  // on success the app remounts, so this component is gone
    if (!ok) { setRestarting(false); setAsking(false); }
  };
  const started = !!state && (state.stage !== "brief" || state.profile.skills.length > 0);
  return (
    <header className="header">
      <div className="brand">
        <JiaAvatar mood={mood} size={40} badge />
        <div style={{ minWidth: 0 }}>
          <b>Jia</b>
          <small aria-live="polite">{label} · Job Intelligence Assistant</small>
        </div>
      </div>
      <div className="meta">
        {state?.model && <span className="chip-meta hide-sm" title="AI model in use"><span className="dot" aria-hidden />{state.model}</span>}
        <ActivityButton />
        <span className="chip-meta num cost" title="AI cost of this session">
          ${spend.toFixed(3)}<span className="hide-sm">&nbsp;this session</span>
        </span>
        <Button size="sm" variant="ghost" className="start-over" onClick={() => setAsking(true)} disabled={!state}
          aria-label="Start over with a new student" title="Start over: clears this student's data and begins a new brief">
          <Icon name="back" size={16} /><span className="hide-sm">Start over</span>
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSettings(true)} disabled={!state} aria-label="Settings: API keys" title="Settings: API keys">
          <Icon name="shield" size={16} /><span className="hide-sm">Settings</span>
        </Button>
        <ThemeToggle />
      </div>
      <KeySettings open={settings} onClose={() => setSettings(false)} />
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

/** Settings: replace the API keys from the interface. The .env keys stay the default; typed keys last until the server
 * restarts and are never shown again, only their last 4 characters. */
function KeySettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    setVals({}); setMsg(null);
    api.keys().then((r) => setKeys(r.keys)).catch(() => setMsg({ ok: false, text: "Couldn't load the key settings." }));
  }, [open]);
  const save = async (change: Record<string, string>) => {
    setBusy(true); setMsg(null);
    try {
      const r = await api.setKeys(change);
      setKeys(r.keys); setVals({});
      setMsg({ ok: true, text: "Saved. New AI calls use these keys until the server restarts." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save the keys." });
    }
    setBusy(false);
  };
  const typed = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim()));
  const where = (k: ApiKey) => k.source === "none" ? "Not set" : `${k.source === ".env" ? "From .env" : "Set here"}${k.ends ? ` · ends in ${k.ends}` : ""}`;
  return (
    <Sheet open={open} onClose={busy ? undefined : onClose} title="Settings: API keys">
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (Object.keys(typed).length) save(typed); }}>
        <p className="small">Jia uses the keys in the server&apos;s <code>.env</code> file by default. A key you type here replaces it on this server
          until it restarts; it isn&apos;t saved to disk, and everyone using this server shares it. Keys are never shown again, only their last 4 characters.</p>
        {!keys && !msg && <p className="small"><span className="spin" aria-hidden /> Loading…</p>}
        {keys?.map((k) => (
          <div className="field" key={k.name}>
            <label htmlFor={`key-${k.name}`}>{k.label}</label>
            <input id={`key-${k.name}`} className="input" type="password" autoComplete="off" spellCheck={false}
              placeholder={k.set ? "Leave empty to keep the current key" : "Paste a key"} aria-describedby={`key-${k.name}-src`}
              value={vals[k.name] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [k.name]: e.target.value }))} />
            <span id={`key-${k.name}-src`} className="tiny" style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {where(k)}
              {k.source === "interface" && <button type="button" className="link-btn" disabled={busy} onClick={() => save({ [k.name]: "" })}>Use the .env key again</button>}
            </span>
          </div>
        ))}
        {msg && <p className={msg.ok ? "small" : "err"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>Close</Button>
          <Button variant="primary" type="submit" loading={busy} loadingLabel="Saving…" disabled={!Object.keys(typed).length}>Save keys</Button>
        </div>
      </form>
    </Sheet>
  );
}
