"use client";
// Custom form controls: no native <select>, <datalist>, range, number, checkbox or colour pickers anywhere.
// Each follows its WAI-ARIA pattern (listbox, combobox, spinbutton, slider, checkbox) with full keyboard support.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

export type Option<T extends string = string> = { value: T; label: string; hint?: string };

function useOutside(ref: React.RefObject<HTMLElement | null>, onOut: () => void, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const h = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [ref, onOut, on]);
}

const pop = { initial: { opacity: 0, y: -4, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -4, scale: 0.98 }, transition: { duration: 0.14 } };
const noop = () => () => {};
/** True only in the browser after hydration, so portals never render on the server. */
const useClient = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * Places a dropdown list (portalled to <body>, position: fixed) against its trigger: at least the trigger's width,
 * flipped above when there is no room below, clamped inside the viewport. It follows scrolling and resizing,
 * closes when the trigger scrolls out of view, and closes on a pointer-down outside both the trigger and the list.
 */
function useFloating(anchor: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, open: boolean, setOpen: (v: boolean) => void) {
  useLayoutEffect(() => {
    if (!open) return;
    let raf = 0;
    const place = () => {
      const a = anchor.current, m = menu.current;
      if (!a || !m) return;
      const r = a.getBoundingClientRect();
      const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight, gap = 6, pad = 8;
      if (r.bottom < 0 || r.top > vh) { setOpen(false); return; } // trigger scrolled away
      const below = vh - r.bottom - gap - pad, above = r.top - gap - pad;
      const want = Math.min(m.scrollHeight, 300);
      const up = below < want && above > below;
      const s = m.style;
      s.minWidth = `${Math.min(r.width, vw - 2 * pad)}px`;
      s.maxWidth = `${Math.max(Math.min(r.width, vw - 2 * pad), Math.min(420, vw - 2 * pad))}px`;
      s.maxHeight = `${Math.max(96, Math.min(300, up ? above : below))}px`;
      s.left = `${Math.min(Math.max(pad, r.left), Math.max(pad, vw - m.offsetWidth - pad))}px`;
      if (up) { s.top = "auto"; s.bottom = `${vh - r.top + gap}px`; } else { s.bottom = "auto"; s.top = `${r.bottom + gap}px`; }
      m.dataset.side = up ? "top" : "bottom";
    };
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    const out = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    place();
    addEventListener("resize", later);
    addEventListener("scroll", later, true);
    document.addEventListener("pointerdown", out);
    return () => { cancelAnimationFrame(raf); removeEventListener("resize", later); removeEventListener("scroll", later, true); document.removeEventListener("pointerdown", out); };
  }, [open, anchor, menu, setOpen]);
}

/** Scrolls only the list (never the page) so option i is fully visible. */
function keepInView(list: HTMLElement | null, i: number) {
  const el = list?.querySelector<HTMLElement>(`[data-i="${i}"]`);
  if (!list || !el) return;
  if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 6;
  else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 6;
}

/** Open/close animation for portalled lists: a short fade and scale from the trigger's edge, fade only with reduced motion. */
function useMenuMotion() {
  const reduce = useReducedMotion();
  return reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.12 } }
    : { initial: { opacity: 0, scale: 0.97 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.97 }, transition: { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] as const } };
}

/** Single choice from a list (replaces <select>). WAI-ARIA select-only combobox: focus stays on the trigger. */
export function Select<T extends string>({ value, options, onChange, label, placeholder = "Choose…", id, invalid, compact, disabled, describedBy }:
  { value: T | ""; options: Option<T>[]; onChange: (v: T) => void; label: string; placeholder?: string; id?: string; invalid?: boolean; compact?: boolean; disabled?: boolean; describedBy?: string }) {
  const auto = useId();
  const bid = id ?? auto;
  const client = useClient();
  const anim = useMenuMotion();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ s: "", t: 0 });
  useFloating(btn, list, open, setOpen);
  useEffect(() => { if (open) keepInView(list.current, hi); }, [hi, open]);
  if (disabled && open) setOpen(false); // a trigger that becomes disabled (e.g. while a course runs) drops its list
  const cur = options.find((o) => o.value === value);
  const openAt = (i?: number) => { setHi(i ?? Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const pick = (o: Option<T> | undefined) => { if (o) onChange(o.value); setOpen(false); btn.current?.focus(); };
  // Typeahead: typing letters jumps to the next option whose label starts with them (resets after a pause).
  const typeahead = (ch: string) => {
    const T = typed.current, now = Date.now();
    T.s = now - T.t > 700 ? ch : T.s + ch; T.t = now;
    const q = T.s.toLowerCase(), n = options.length, from = open ? hi : Math.max(0, options.findIndex((o) => o.value === value));
    for (let k = T.s.length === 1 ? 1 : 0; k <= n; k++) {
      const i = (from + k) % n;
      if (options[i]?.label.toLowerCase().startsWith(q)) return i;
    }
    return -1;
  };
  const key = (e: React.KeyboardEvent) => {
    if (disabled || !options.length) return;
    if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = typeahead(e.key);
      if (i >= 0) { e.preventDefault(); if (open) setHi(i); else openAt(i); }
      return;
    }
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openAt(); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); openAt(e.key === "Home" ? 0 : options.length - 1); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(options.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Home" || e.key === "PageUp") { e.preventDefault(); setHi(0); }
    else if (e.key === "End" || e.key === "PageDown") { e.preventDefault(); setHi(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(options[hi]); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } // don't also close a surrounding sheet
    else if (e.key === "Tab") setOpen(false);
  };
  return (
    <div className={`cx-select${compact ? " compact" : ""}`}>
      <button ref={btn} type="button" id={bid} role="combobox" className={`cx-trigger${invalid ? " invalid" : ""}`} aria-haspopup="listbox" aria-expanded={open}
        aria-label={cur ? `${label}: ${cur.label}` : label} aria-invalid={invalid || undefined} aria-describedby={describedBy} disabled={disabled}
        onClick={() => (open ? setOpen(false) : openAt())} onKeyDown={key} title={cur?.label}
        aria-activedescendant={open ? `${bid}-o${hi}` : undefined} aria-controls={`${bid}-list`}>
        <span className={cur ? "" : "ph"}>{cur?.label ?? placeholder}</span>
        <Icon name="chevron" size={16} />
      </button>
      {client && createPortal(
        <AnimatePresence>
          {open && (
            <motion.ul {...anim} className="cx-menu" role="listbox" id={`${bid}-list`} aria-label={label} ref={list}>
              {options.map((o, i) => (
                <li key={o.value} id={`${bid}-o${i}`} data-i={i} role="option" aria-selected={o.value === value}
                  className={i === hi ? "hi" : undefined} onPointerMove={() => i !== hi && setHi(i)}
                  onPointerDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
                  <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
                  {o.value === value && <Icon name="check" size={16} />}
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** Single choice from a long list, filtered by typing (like LinkedIn's location filter). WAI-ARIA editable combobox
 *  with list autocomplete: the input shows the choice; focus clears it to search; arrows move, Enter picks, Esc restores. */
export function SearchSelect<T extends string>({ value, options, onChange, label, placeholder = "Type to search", id, compact, empty = "No matches" }:
  { value: T; options: Option<T>[]; onChange: (v: T) => void; label: string; placeholder?: string; id?: string; compact?: boolean; empty?: string }) {
  const auto = useId();
  const bid = id ?? auto;
  const client = useClient();
  const anim = useMenuMotion();
  const [q, setQ] = useState<string | null>(null);  // null: not searching, the input shows the current choice
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const close = () => { setOpen(false); setQ(null); };
  useFloating(field, list, open, setOpen);
  useEffect(() => { if (open) keepInView(list.current, hi); }, [hi, open]);
  const cur = options.find((o) => o.value === value);
  const needle = (q ?? "").trim().toLowerCase();
  const items = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
  const start = () => { setQ(""); setOpen(true); setHi(Math.max(0, options.findIndex((o) => o.value === value))); };
  const pick = (o: Option<T> | undefined) => { if (o) onChange(o.value); close(); };
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { start(); return; }
      setHi((h) => e.key === "ArrowDown" ? Math.min(items.length - 1, h + 1) : Math.max(0, h - 1));
    } else if (open && (e.key === "PageUp" || e.key === "PageDown")) { e.preventDefault(); setHi(e.key === "PageUp" ? 0 : items.length - 1); }
    else if (e.key === "Enter") { if (open) { e.preventDefault(); pick(items[hi]); } else start(); }
    else if (e.key === "Escape" && (open || q !== null)) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") close();
  };
  return (
    <div className={`cx-combo cx-search${compact ? " compact" : ""}`}>
      <div ref={field} className="cx-trigger cx-input" data-open={open || undefined}
        onPointerDown={(e) => { if (!(e.target instanceof HTMLInputElement)) { e.preventDefault(); e.currentTarget.querySelector("input")?.focus(); } }}>
        <input id={bid} role="combobox" aria-expanded={open} aria-controls={`${bid}-list`} aria-autocomplete="list" aria-label={label}
          aria-activedescendant={open && items[hi] ? `${bid}-o${hi}` : undefined} autoComplete="off" spellCheck={false}
          value={q ?? cur?.label ?? ""} placeholder={cur?.label ?? placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus={start} onBlur={close} onKeyDown={key} />
        <Icon name="chevron" size={16} />
      </div>
      <span className="sr-only" aria-live="polite">{open && needle ? `${items.length} result${items.length === 1 ? "" : "s"}` : ""}</span>
      {client && createPortal(
        <AnimatePresence>
          {open && (
            <motion.ul {...anim} className="cx-menu" role="listbox" id={`${bid}-list`} aria-label={label} ref={list}>
              {items.map((o, i) => (
                <li key={o.value} id={`${bid}-o${i}`} data-i={i} role="option" aria-selected={o.value === value}
                  className={i === hi ? "hi" : undefined} onPointerMove={() => i !== hi && setHi(i)}
                  onPointerDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
                  <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
                  {o.value === value && <Icon name="check" size={16} />}
                </li>
              ))}
              {!items.length && <li role="presentation" aria-disabled className="cx-empty">{empty}</li>}
            </motion.ul>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** Pick several values from a list by typing (replaces <datalist>). Free text is allowed only with allowCustom. */
export function MultiCombo({ values, options, onChange, label, placeholder = "Type to search", allowCustom, max = 12, invalid, id, describedBy, strayMsg = "Pick an option from the list." }:
  { values: string[]; options: string[]; onChange: (v: string[]) => void; label: string; placeholder?: string; allowCustom?: boolean; max?: number; invalid?: boolean; id?: string; describedBy?: string; strayMsg?: string }) {
  const auto = useId();
  const bid = id ?? auto;
  const client = useClient();
  const anim = useMenuMotion();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { if (open) keepInView(list.current, hi); }, [hi, open]);
  const norm = (s: string) => s.trim().toLowerCase();
  const matches = options.filter((o) => !values.some((v) => norm(v) === norm(o)) && norm(o).includes(norm(q))).slice(0, 8);
  const exact = options.find((o) => norm(o) === norm(q));
  const canCustom = allowCustom && q.trim().length > 1 && !exact && !values.some((v) => norm(v) === norm(q));
  const items = [...matches, ...(canCustom ? [q.trim()] : [])];
  const full = values.length >= max;
  const shown = open && items.length > 0;
  useFloating(field, list, shown, setOpen);
  const add = (v: string) => {
    const clean = v.trim().replace(/\s+/g, " ").slice(0, 60);
    if (!clean || full || values.some((x) => norm(x) === norm(clean))) return;
    onChange([...values, clean]); setQ(""); setHi(0); setOpen(false);
  };
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (!shown) { setOpen(true); setHi(0); } else setHi((h) => Math.min(items.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (!shown) { setOpen(true); setHi(Math.max(0, items.length - 1)); } else setHi((h) => Math.max(0, h - 1)); }
    else if (shown && (e.key === "PageUp" || e.key === "PageDown")) { e.preventDefault(); setHi(e.key === "PageUp" ? 0 : items.length - 1); }
    else if (e.key === "Enter" || e.key === ",") {
      if (q.trim() || (shown && items[hi])) e.preventDefault();
      const pick = shown && items[hi] ? items[hi] : exact ?? (allowCustom ? q : "");
      if (pick) add(pick);
    } else if (e.key === "Backspace" && !q && values.length) onChange(values.slice(0, -1));
    else if (e.key === "Escape") {
      if (shown) { e.preventDefault(); e.stopPropagation(); setOpen(false); } // first Escape closes the list only
      else if (q) { e.preventDefault(); e.stopPropagation(); setQ(""); }
    } else if (e.key === "Tab") setOpen(false);
  };
  const strayText = q.trim() && !exact && !allowCustom && !matches.length;
  return (
    <div className="cx-combo">
      {values.length > 0 && (
        <ul className="cx-tags" aria-label={`${label}, chosen`}>
          <AnimatePresence initial={false}>
            {values.map((v) => (
              <motion.li key={v} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} className="cx-tag">
                {v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><Icon name="x" size={14} /></button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      <div ref={field} className={`cx-trigger cx-input${invalid || strayText ? " invalid" : ""}`} data-open={shown || undefined}
        onPointerDown={(e) => { if (!full && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); e.currentTarget.querySelector("input")?.focus(); setOpen(true); } }}>
        <input id={bid} role="combobox" aria-expanded={shown} aria-controls={`${bid}-list`} aria-autocomplete="list"
          aria-label={label} aria-invalid={invalid || !!strayText || undefined} aria-describedby={[describedBy, strayText ? `${bid}-stray` : ""].filter(Boolean).join(" ") || undefined} aria-activedescendant={shown && items[hi] ? `${bid}-o${hi}` : undefined}
          value={q} placeholder={full ? `Up to ${max}` : placeholder} disabled={full} maxLength={60}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={key} autoComplete="off" />
        <Icon name="chevron" size={16} />
      </div>
      {strayText && <p className="err" role="alert" id={`${bid}-stray`}>{strayMsg}</p>}
      {client && createPortal(
        <AnimatePresence>
          {shown && (
            <motion.ul {...anim} className="cx-menu" role="listbox" id={`${bid}-list`} aria-label={label} ref={list}>
              {items.map((o, i) => (
                <li key={o} id={`${bid}-o${i}`} data-i={i} role="option" aria-selected={i === hi} className={i === hi ? "hi" : undefined}
                  onPointerMove={() => i !== hi && setHi(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => add(o)}>
                  <span>{canCustom && i === items.length - 1 ? <>Add “{o}”</> : o}</span>
                </li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** Whole or decimal number with − / + steppers (replaces type=number). Empty is allowed and reported as null. */
export function NumberField({ value, onChange, min = 0, max = 1e9, step = 1, label, id, suffix, placeholder, invalid, describedBy }:
  { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; label: string; id?: string; suffix?: string; placeholder?: string; invalid?: boolean; describedBy?: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => { setText(value == null ? "" : String(value)); }, [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n / step) * step));
  const commit = (t: string) => {
    const s = t.replace(/[,\s]/g, "");
    if (s === "") { onChange(null); return; }
    const n = Number(s);
    if (Number.isFinite(n)) onChange(clamp(n)); else setText(value == null ? "" : String(value));
  };
  const bump = (d: number) => onChange(clamp((value ?? min) + d));
  const bad = text !== "" && !/^-?\d*\.?\d*$/.test(text.replace(/[,\s]/g, ""));
  return (
    <div className={`cx-number${invalid || bad ? " invalid" : ""}`}>
      <button type="button" aria-label={`Decrease ${label}`} onClick={() => bump(-step)} disabled={value != null && value <= min}><Icon name="minus" size={16} /></button>
      <input id={id} inputMode="decimal" role="spinbutton" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value ?? undefined}
        aria-invalid={invalid || bad || undefined} aria-describedby={describedBy} value={text} placeholder={placeholder}
        onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); bump(step); } if (e.key === "ArrowDown") { e.preventDefault(); bump(-step); } if (e.key === "Enter") commit(text); }} />
      {suffix && <span className="sfx">{suffix}</span>}
      <button type="button" aria-label={`Increase ${label}`} onClick={() => bump(step)} disabled={value != null && value >= max}><Icon name="plus" size={16} /></button>
    </div>
  );
}

/** Styled slider: a native range input underneath (keyboard + screen readers), fully custom drawn. */
export function Slider({ value, onChange, min, max, step = 1, label, id, format }:
  { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; label: string; id?: string; format?: (v: number) => string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="cx-slider" style={{ ["--p" as string]: `${pct}%` }}>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-label={label}
        aria-valuetext={format ? format(value) : String(value)} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

/** Custom checkbox (visual box; the real input stays for accessibility). */
export function Check({ checked, onChange, label, hideLabel }: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean }) {
  return (
    <label className="cx-check" onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={hideLabel ? label : undefined} />
      <span className="box" aria-hidden>
        <motion.svg viewBox="0 0 24 24" width="14" height="14" initial={false} animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}>
          <motion.path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
            initial={false} animate={{ pathLength: checked ? 1 : 0 }} transition={{ duration: 0.18 }} />
        </motion.svg>
      </span>
      {!hideLabel && <span>{label}</span>}
    </label>
  );
}

/**
 * Small (i) button; its text stays hidden until hover, keyboard focus or a click (click pins it open).
 * The popover is portalled to <body> (position: fixed) so no card clips it: above the button when there is room,
 * otherwise below, clamped inside the viewport. Escape, blur and an outside click close it.
 */
export function InfoTip({ children, label = "More info" }: { children: ReactNode; label?: string }) {
  const [hover, setHover] = useState(false), [focus, setFocus] = useState(false), [pinned, setPinned] = useState(false);
  const open = hover || focus || pinned;
  const id = useId();
  const client = useClient();
  const btn = useRef<HTMLButtonElement>(null), tip = useRef<HTMLSpanElement>(null);
  useOutside(btn, () => setPinned(false), pinned);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = btn.current?.getBoundingClientRect(), t = tip.current;
      if (!b || !t) return;
      const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight, gap = 8, pad = 8;
      const above = b.top - gap - t.offsetHeight >= pad;
      t.style.top = `${above ? b.top - gap - t.offsetHeight : Math.min(b.bottom + gap, vh - t.offsetHeight - pad)}px`;
      t.style.left = `${Math.max(pad, Math.min(b.left + b.width / 2 - t.offsetWidth / 2, vw - t.offsetWidth - pad))}px`;
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setHover(false); setFocus(false); setPinned(false); } };
    place();
    addEventListener("scroll", place, true); addEventListener("resize", place); addEventListener("keydown", esc);
    return () => { removeEventListener("scroll", place, true); removeEventListener("resize", place); removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <span className="cx-tip" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button ref={btn} type="button" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={() => setPinned((p) => !p)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setFocus(true)}
        onBlur={() => { setFocus(false); setPinned(false); }}>
        <Icon name="info" size={15} />
      </button>
      {client && createPortal(
        <AnimatePresence>{open && <motion.span ref={tip} {...pop} role="tooltip" id={id} className="cx-tipbox">{children}</motion.span>}</AnimatePresence>,
        document.body)}
    </span>
  );
}

/** Colour swatches + a hex field (replaces type=color). */
export function Swatches({ value, onChange, colors, label }: { value: string; onChange: (v: string) => void; colors: string[]; label: string }) {
  const [hex, setHex] = useState(value);
  useEffect(() => setHex(value), [value]);
  const ok = /^#[0-9a-f]{6}$/i.test(hex);
  return (
    <div className="cx-swatches" role="radiogroup" aria-label={label}>
      {colors.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={c.toLowerCase() === value.toLowerCase()} aria-label={c} style={{ background: c }} onClick={() => onChange(c)} />
      ))}
      <input className={`cx-hex${ok ? "" : " invalid"}`} aria-label={`${label}, hex code`} value={hex} maxLength={7}
        onChange={(e) => { const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`; setHex(v); if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v); }} />
    </div>
  );
}

/** Light / dark toggle; the choice is saved and applied before paint by the layout's boot script. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => { setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light"); }, []);
  const flip = () => {
    const t = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("jia-theme", t); } catch { /* private mode: fine, it just won't persist */ }
    setTheme(t);
  };
  return (
    <button type="button" className="cx-theme" onClick={flip} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={theme} initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.2 }} style={{ display: "grid" }}>
          <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

export type LoadStep = { label: string; detail?: string; state: "todo" | "doing" | "done" | "error" };

/** Animated checklist loader: what JIA is doing, step by step. Use `full` for a whole-stage takeover. */
export function StepLoader({ title, steps, full, note }: { title: string; steps: LoadStep[]; full?: boolean; note?: ReactNode }) {
  const reduce = useReducedMotion();
  const done = steps.filter((s) => s.state === "done").length;
  return (
    <div className={`cx-loader${full ? " full" : ""}`} role="status" aria-live="polite">
      <div className="cx-orb" aria-hidden>{!reduce && <><span /><span /><span /></>}</div>
      <h2 className="cx-loader-title">{title}</h2>
      <div className="cx-progress" aria-hidden><motion.i animate={{ width: `${Math.max(6, (done / Math.max(1, steps.length)) * 100)}%` }} transition={{ type: "spring", bounce: 0, duration: 0.6 }} /></div>
      <ol className="cx-steps">
        {steps.map((s, i) => (
          <motion.li key={s.label} initial={{ opacity: 0, x: -8 }} animate={{ opacity: s.state === "todo" ? 0.45 : 1, x: 0 }} transition={{ delay: reduce ? 0 : i * 0.05 }} className={s.state}>
            <span className="dot" aria-hidden>{s.state === "done" ? <Icon name="check" size={14} /> : s.state === "error" ? <Icon name="x" size={14} /> : s.state === "doing" ? <span className="spin" /> : null}</span>
            <span><b>{s.label}</b>{s.detail && <small>{s.detail}</small>}</span>
            <span className="sr-only">{s.state === "done" ? "done" : s.state === "doing" ? "in progress" : s.state === "error" ? "failed" : "waiting"}</span>
          </motion.li>
        ))}
      </ol>
      {note && <div className="cx-loader-note">{note}</div>}
    </div>
  );
}

/** One-line loader with a live label, for buttons and small waits. */
export function Working({ label }: { label: string }) {
  return <span className="cx-working" role="status"><span className="spin" aria-hidden /><AnimatePresence mode="wait"><motion.span key={label} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>{label}</motion.span></AnimatePresence></span>;
}

/** Cycles through what a slow call is doing, so a wait never looks frozen. */
export function useCycle(labels: string[], on: boolean, ms = 2200) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!on) { setI(0); return; }
    const t = setInterval(() => setI((x) => Math.min(labels.length - 1, x + 1)), ms);
    return () => clearInterval(t);
  }, [on, labels.length, ms]);
  return labels[i];
}
