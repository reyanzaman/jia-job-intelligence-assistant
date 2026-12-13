"use client";
import { useEffect, useRef, useState } from "react";
import { onPasscodeNeeded } from "@/lib/api";
import { Button } from "./Button";
import { Sheet } from "./Sheet";

/** Opens whenever any call returns 401; the passcode lives in sessionStorage only. */
export function PassSheet() {
  const [open, setOpen] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [val, setVal] = useState("");
  const resolver = useRef<((v: string) => void) | null>(null);
  useEffect(() => {
    onPasscodeNeeded((w) => new Promise((ok) => { setWrong(w); setVal(""); setOpen(true); resolver.current = ok; }));
    return () => onPasscodeNeeded(null);
  }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!val.trim()) return;
    setOpen(false);
    resolver.current?.(val.trim());
  };
  return (
    <Sheet open={open} title="Demo passcode">
      <form onSubmit={submit} className="stack">
        <p className="sub">This demo is locked so only judges and the team can use it. Enter the passcode you were given.</p>
        <div className="field">
          <label htmlFor="pass">Passcode</label>
          <input id="pass" className="input" type="password" autoComplete="off" value={val} onChange={(e) => setVal(e.target.value)} aria-describedby={wrong ? "pass-err" : undefined} />
          {wrong && <span id="pass-err" className="err" role="alert">That passcode didn&apos;t work. Try again.</span>}
        </div>
        <Button type="submit" variant="primary" size="lg">Unlock Jia</Button>
      </form>
    </Sheet>
  );
}
