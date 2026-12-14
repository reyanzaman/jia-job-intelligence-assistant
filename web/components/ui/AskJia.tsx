"use client";
import { CopilotChat, CopilotKitProvider, useAgent, useCopilotKit, UseAgentUpdate } from "@copilotkit/react-core/v2";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Component, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { passcode, sid } from "@/lib/api";
import { sheet } from "@/lib/motion";
import { useJia } from "@/lib/store";
import { listen, speak, speechSupported, stopSpeaking } from "@/lib/voice";
import { JiaAvatar } from "../graphics/JiaAvatar";
import { Waveform } from "../graphics/Waveform";
import { Button } from "./Button";
import { Icon } from "./Icon";

/** CopilotKit provider: the runtime route forwards these headers to Jia's Python /agui endpoint. */
export function JiaCopilot({ children }: { children: ReactNode }) {
  const [down, setDown] = useState(false);
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit" enableInspector={false} showIntelligenceIndicator={false}
      headers={() => ({ "X-Passcode": passcode.get(), "X-Jia-Session": sid.get() })}
      onError={(e) => { console.warn("[Jia chat]", e.code, e.error?.message); setDown(true); }}>
      <ChatDown.Provider value={{ down, setDown }}>{children}</ChatDown.Provider>
    </CopilotKitProvider>
  );
}

const ChatDown = createContext<{ down: boolean; setDown: (v: boolean) => void }>({ down: false, setDown: () => {} });

class Guard extends Component<{ children: ReactNode; fallback: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  componentDidCatch(e: unknown) { console.warn("[Jia chat] render error", e); }
  render() { return this.state.err ? this.props.fallback : this.props.children; }
}

const Starting = () => (
  <div className="chat-down" role="status">
    <JiaAvatar mood="thinking" size={56} />
    <p className="h4" style={{ color: "var(--ink)" }}>Jia chat is starting</p>
    <p className="small">The chat service isn&apos;t answering yet. The journey on the left keeps working; try the chat again in a moment.</p>
  </div>
);

/** Floating "Ask Jia" panel with mic input and spoken replies. Registers store.ask() for other stages. */
export function AskJia() {
  const { setAsk, setMood, sid: id } = useJia();
  const { down, setDown } = useContext(ChatDown);
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  const [hearing, setHearing] = useState("");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const reduce = useReducedMotion();
  const { copilotkit } = useCopilotKit();
  const { agent } = useAgent({ agentId: "default", updates: [UseAgentUpdate.OnMessagesChanged, UseAgentUpdate.OnRunStatusChanged] });
  const stopRef = useRef<() => void>(() => {});

  const send = useCallback(async (text: string, o?: { open?: boolean; voice?: boolean }) => {
    if (o?.open !== false) setOpen(true);
    if (o?.voice) setVoice(true);
    setDown(false);
    try {
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: text });
      await copilotkit.runAgent({ agent });
    } catch (e) {
      console.warn("[Jia chat] run failed", e);
      setDown(true);
    }
  }, [agent, copilotkit, setDown]);

  useEffect(() => { setAsk(send); }, [send, setAsk]);
  const retry = useCallback(async () => {
    setDown(false);
    try { await copilotkit.runAgent({ agent }); } catch (e) { console.warn("[Jia chat] retry failed", e); setDown(true); }
  }, [agent, copilotkit, setDown]);

  // Speak the newest assistant reply when a run finishes (voice on).
  const wasRunning = useRef(false);
  useEffect(() => {
    const running = agent.isRunning;
    if (wasRunning.current && !running && voice) {
      const last = [...agent.messages].reverse().find((m) => m.role === "assistant");
      const text = last && typeof last.content === "string" ? last.content : "";
      if (text) {
        void speak(text, () => { setSpeaking(true); setMood("speaking"); }).finally(() => { setSpeaking(false); setMood("idle"); });
      }
    }
    wasRunning.current = running;
  }, [agent.isRunning, agent.messages, voice, setMood]);

  const mic = () => {
    if (listening) { stopRef.current(); return; }
    stopSpeaking();
    setListening(true); setMood("listening"); setHearing("");
    let finalText = "";
    stopRef.current = listen((t, fin) => { setHearing(t); if (fin) finalText = t; }, (err) => {
      setListening(false); setMood("idle"); setHearing("");
      if (err) setHearing(err);
      else if (finalText.trim()) { setVoice(true); void send(finalText.trim()); }
    });
  };

  return (
    <>
      <AnimatePresence>
        {!open && (
          <motion.button key="fab" className="fab" onClick={() => setOpen(true)} aria-label="Ask Jia"
            initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} whileTap={{ scale: 0.97 }}>
            <JiaAvatar mood={agent.isRunning ? "thinking" : "idle"} size={40} />
            Ask Jia
          </motion.button>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.section key="panel" className="chat-panel" aria-label="Ask Jia chat"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }} transition={reduce ? { duration: 0.2 } : sheet}
            style={{ transformOrigin: "bottom right" }}>
            <div className="chat-head">
              <JiaAvatar mood={listening ? "listening" : speaking ? "speaking" : agent.isRunning ? "thinking" : "idle"} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>Ask Jia</b>
                <div className="tiny" aria-live="polite">{listening ? (hearing || "Listening…") : speaking ? "Speaking" : agent.isRunning ? "Thinking…" : hearing || "Jobs, gaps, interviews, anything"}</div>
              </div>
              {speechSupported() && (
                <Button icon variant={listening ? "danger" : "ghost"} onClick={mic} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak to Jia"}>
                  <Icon name="mic" />
                </Button>
              )}
              <Button icon variant="ghost" onClick={() => { setVoice((v) => !v); stopSpeaking(); }} aria-pressed={voice} aria-label={voice ? "Turn spoken replies off" : "Turn spoken replies on"}>
                <Icon name={voice ? "speaker" : "mute"} />
              </Button>
              <Button icon variant="ghost" onClick={() => setOpen(false)} aria-label="Close chat"><Icon name="x" /></Button>
            </div>
            <div className="chat-body">
              {(listening || speaking) && (
                <div style={{ position: "absolute", inset: "0 0 auto 0", zIndex: 2, display: "grid", placeItems: "center", padding: 8, background: "var(--material-strong)" }}>
                  <Waveform active tone={listening ? "red" : "brand"} bars={20} />
                </div>
              )}
              {down && (
                <div className="small" role="alert" style={{ position: "absolute", zIndex: 3, inset: "8px 8px auto 8px", padding: "8px 8px 8px 12px", borderRadius: 12, background: "var(--amber-soft)", color: "var(--amber-ink)", display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ flex: 1 }}>Jia couldn&apos;t answer just now (the AI may be busy). Your message is kept.</span>
                  <Button size="sm" onClick={retry} disabled={agent.isRunning}>Try again</Button>
                  <Button size="sm" icon variant="ghost" onClick={() => setDown(false)} aria-label="Dismiss"><Icon name="x" size={14} /></Button>
                </div>
              )}
              {id ? (
                <Guard fallback={<Starting />}>
                  <CopilotChat agentId="default" labels={{ chatInputPlaceholder: "Ask Jia anything…" }} className="jia-chat" />
                </Guard>
              ) : <Starting />}
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}
