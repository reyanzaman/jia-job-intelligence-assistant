// Voice in (Web Speech API, Chrome/Edge) and out (JIA's /api/tts, falling back to the device voice).
import { api } from "./api";

type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };

export function speechSupported() {
  return typeof window !== "undefined" && !!((window as unknown as Record<string, unknown>).SpeechRecognition || (window as unknown as Record<string, unknown>).webkitSpeechRecognition);
}

/** Listen once; calls onText with the interim/final transcript. Returns a stop function. */
export function listen(onText: (t: string, final: boolean) => void, onEnd: (err?: string) => void): () => void {
  const W = window as unknown as Record<string, new () => Rec>;
  const Ctor = W.SpeechRecognition || W.webkitSpeechRecognition;
  if (!Ctor) { onEnd("Voice input needs Chrome or Edge"); return () => {}; }
  const r = new Ctor();
  r.lang = "en-MY"; r.interimResults = true; r.continuous = false;
  r.onresult = (e) => {
    let t = "", fin = false;
    for (let i = 0; i < e.results.length; i++) { t += e.results[i][0].transcript; fin = fin || e.results[i].isFinal; }
    onText(t, fin);
  };
  r.onerror = (e) => onEnd(e.error === "not-allowed" ? "Microphone permission was denied" : e.error);
  r.onend = () => onEnd();
  r.start();
  return () => r.stop();
}

let current: HTMLAudioElement | null = null;
let settle: (() => void) | null = null; // resolves the in-flight speak() when stopped
export function stopSpeaking() {
  token++;
  settle?.(); settle = null;
  const c = current; current = null; c?.pause();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  talk(false); setVoice("idle");
}

// ---- who is talking, and how loud (drives the call tiles' speaking rings) ----
type Speaker = { voice?: string; style?: string; gender?: "m" | "f"; noDevice?: boolean };
let fallbackSpeaker: Speaker | null = null;
/** The voice used when speak() is called without one (the one-to-one interviewer while their call is open). */
export function setDefaultSpeaker(s: Speaker | null) { fallbackSpeaker = s; }

let talking = false;
const subs = new Set<(on: boolean) => void>();
function talk(on: boolean) { if (on !== talking) { talking = on; subs.forEach((f) => f(on)); } }
/** Subscribe to "a voice is playing" changes; returns the unsubscribe. */
export function onTalking(f: (on: boolean) => void) { subs.add(f); return () => { subs.delete(f); }; }

let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let buf: Uint8Array<ArrayBuffer> | null = null;
let synthetic = false; // the device voice can't be measured: the level is simulated
/** Route a TTS clip through an AnalyserNode so the page can show its real loudness. Only when the audio context is
 *  running: a suspended context would silence the clip. */
let roomIn: ConvolverNode | null = null;
/** A small meeting room, made in code: a short burst of decaying noise as the impulse (about 0.35 s, mostly early
 *  reflections), mixed in quietly with the top end rolled off, so voices sound like people across a table, not a studio. */
function room(c: AudioContext, out: AudioNode): ConvolverNode {
  if (roomIn) return roomIn;
  const len = Math.round(c.sampleRate * 0.35), ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < c.sampleRate * 0.012 ? 0.3 : 1);
  }
  const conv = c.createConvolver(); conv.buffer = ir;
  const tone = c.createBiquadFilter(); tone.type = "lowpass"; tone.frequency.value = 3800;
  const wet = c.createGain(); wet.gain.value = 0.16;
  conv.connect(tone); tone.connect(wet); wet.connect(out);
  return (roomIn = conv);
}
async function measure(a: HTMLAudioElement, withRoom = false) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 150))]);
    if (ctx.state !== "running") return;
    if (!analyser) { analyser = ctx.createAnalyser(); analyser.fftSize = 512; analyser.smoothingTimeConstant = 0.6; analyser.connect(ctx.destination); buf = new Uint8Array(analyser.fftSize); }
    const src = ctx.createMediaElementSource(a);
    src.connect(analyser);
    if (withRoom) src.connect(room(ctx, analyser));
  } catch { /* no analyser: the ring just glows steadily */ }
}
/** Loudness of whatever is speaking now, 0..1. */
export function audioLevel(): number {
  if (!talking) return 0;
  if (synthetic || !analyser || !buf) return 0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 140)) * Math.random();
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
  return Math.min(1, Math.sqrt(sum / buf.length) * 4);
}

let token = 0;
const FEMALE = /female|zira|susan|hazel|samantha|karen|victoria|moira|tessa|fiona|aria|jenny|libby|sonia|natasha|heera|neerja|yasmin|clara|emma|ava|serena/i;
const MALE = /\bmale|david|mark|george|daniel|alex|guy|ryan|ravi|james|thomas|fred|oliver|william|prabhat|wayne|brian|christopher|eric|roger/i;

// ---- voice state, for loaders: "preparing" while a clip is being made, "text" when it failed and only the text shows ----
export type VoiceState = "idle" | "preparing" | "speaking" | "text";
let vstate: VoiceState = "idle";
const vsubs = new Set<(s: VoiceState) => void>();
function setVoice(s: VoiceState) { if (s !== vstate) { vstate = s; vsubs.forEach((f) => f(s)); } }
/** Subscribe to the voice state (for "Arif is thinking…" loaders); returns the unsubscribe. */
export function onVoice(f: (s: VoiceState) => void) { vsubs.add(f); f(vstate); return () => { vsubs.delete(f); }; }

// ---- clips made ahead: the next lines are fetched while the current one plays ----
/** The exact text a clip is made from (the server cleans it the same way: unlockd/llm.py speech_text). */
// "JIA" is written in capitals but said as a word (same rule as speech_text on the server, so cached clips match)
const cleanText = (t: string) => t.replace(/[*_#`>]/g, "").replace(/\bJIA\b/g, "Jia").trim().slice(0, 1200);
const clips = new Map<string, Promise<Blob | null>>();
const clipKey = (t: string, voice: string, style: string) => `${voice}|${style.trim()}|${cleanText(t)}`;
function clip(text: string, voice: string, style: string): Promise<Blob | null> {
  const k = clipKey(text, voice, style);
  let p = clips.get(k);
  if (!p) {
    const once = () => Promise.race([api.tts(cleanText(text), voice, style), new Promise<null>((r) => setTimeout(() => r(null), 40000))]);
    // a network blip is retried once; a 204 (the server tried every voice model) is not
    p = once().catch(() => once()).catch(() => null);
    p.then((b) => { if (!b) clips.delete(k); });
    clips.set(k, p);
    if (clips.size > 40) clips.delete(clips.keys().next().value as string);
  }
  return p;
}
/** Start fetching the clip for a line that will be spoken soon (same voice and style as the later speak() call). */
export function prefetchVoice(text: string, voice = "", style = "") {
  if (cleanText(text)) void clip(text, voice, style);
}

/** Speak text; resolves when finished or stopped (true when a real voice played). `voice` is a voice name for /api/tts and
 *  `style` a free-text speaking instruction ("soft, hesitant"). With `noDevice` the robotic device voice is never used: if no
 *  clip can be made, the state turns to "text" for a reading pause instead. pitch/rate/voiceIndex vary the device voice. */
export async function speak(text: string, onStart?: () => void, o: { voice?: string; style?: string; pitch?: number; rate?: number; voiceIndex?: number; gender?: "m" | "f"; noDevice?: boolean; room?: boolean } = {}): Promise<boolean> {
  stopSpeaking();
  const mine = ++token;
  if (!o.voice && fallbackSpeaker) o = { ...fallbackSpeaker, ...o, voice: fallbackSpeaker.voice };
  const clean = cleanText(text);
  if (!clean) return false;
  setVoice("preparing");
  const blob = await clip(text, o.voice ?? "", o.style ?? "");
  if (mine !== token) return false;
  if (blob) {
    const a = new Audio(URL.createObjectURL(blob));
    current = a;
    if (o.rate) a.playbackRate = Math.max(0.9, Math.min(1.1, o.rate)); // a person's own pace; pitch is kept
    await measure(a, o.room);
    if (mine !== token) return false;
    synthetic = !analyser;
    await new Promise<void>((ok) => {
      settle = ok;
      const end = () => { URL.revokeObjectURL(a.src); ok(); };
      a.onended = end; a.onerror = end; a.onpause = end;
      a.onplaying = () => { if (mine === token) { talk(true); setVoice("speaking"); onStart?.(); } };
      a.play().catch(end);
    });
    if (mine === token) { talk(false); setVoice("idle"); }
    return true;
  }
  if (o.noDevice || typeof speechSynthesis === "undefined") { // no robotic stand-in: give the reader time with the text
    setVoice("text");
    await new Promise<void>((ok) => { settle = ok; setTimeout(ok, Math.min(9000, 1500 + clean.length * 30)); });
    if (mine === token) setVoice("idle");
    return false;
  }
  await new Promise<void>((ok) => {
    settle = ok;
    setTimeout(ok, 4000 + clean.length * 90); // some engines never fire onend
    const u = new SpeechSynthesisUtterance(clean);
    const all = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
    const fem = (v: SpeechSynthesisVoice) => FEMALE.test(v.name);
    // Device voices rarely say their gender in a field, so match it from well-known names.
    const en = o.gender ? all.filter((v) => (o.gender === "f" ? fem(v) : !fem(v) && MALE.test(v.name))) : all;
    const pick = en.length ? en : all;
    if ((o.voiceIndex != null || o.gender) && pick.length) u.voice = pick[(o.voiceIndex ?? 0) % pick.length];
    u.pitch = o.pitch ?? 1; u.rate = o.rate ?? 1;
    u.onstart = () => { synthetic = true; talk(true); setVoice("speaking"); onStart?.(); }; u.onend = () => ok(); u.onerror = () => ok();
    speechSynthesis.speak(u);
  });
  if (mine === token) { talk(false); setVoice("idle"); }
  return false;
}
