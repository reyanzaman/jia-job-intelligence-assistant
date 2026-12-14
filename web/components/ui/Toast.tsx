"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import { Icon } from "./Icon";

export function Toast() {
  const { error, setError, retry } = useJia();
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), retry ? 12000 : 7000); // a retry offer stays up longer
    return () => clearTimeout(t);
  }, [error, setError, retry]);
  return (
    <div aria-live="assertive">
      <AnimatePresence>
        {error && (
          <motion.div className="toast" role="alert" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={spring}>
            <Icon name="alert" size={18} />
            <span style={{ flex: 1 }}>{error}</span>
            {retry && <button className="toast-retry" onClick={() => { setError(""); retry(); }}>Retry</button>}
            <button onClick={() => setError("")} aria-label="Dismiss">Close</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
