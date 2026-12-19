"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { sheet } from "@/lib/motion";

/** Modal sheet: slides up on phones, drops in on desktop. Escape and the scrim close it. Focus moves inside. */
export function Sheet({ open, onClose, title, children, labelledBy }: { open: boolean; onClose?: () => void; title: string; children: ReactNode; labelledBy?: string }) {
  const reduce = useReducedMotion();
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  // The latest onClose, read at Escape time. Callers pass inline arrows, so with onClose in the effect's deps every
  // parent render (each keystroke in a field inside the sheet) re-ran the effect: focus jumped out and back in, a keystroke was lost.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>("input,textarea,select,button")?.focus(), 50);
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close.current?.(); };
    addEventListener("keydown", k);
    return () => { clearTimeout(t); removeEventListener("keydown", k); prev?.focus?.(); };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div key="sheet" ref={ref} className="sheet" role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? id}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: 40 }}
            transition={reduce ? { duration: 0.2 } : sheet}>
            <div className="grab" aria-hidden />
            <h2 id={id} className="h3" style={{ marginBottom: 8 }}>{title}</h2>
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
