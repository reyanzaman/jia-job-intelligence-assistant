"use client";
import { motion, type HTMLMotionProps } from "motion/react";
import { forwardRef, type ReactNode } from "react";

type Props = Omit<HTMLMotionProps<"button">, "children"> & {
  variant?: "primary" | "go" | "ghost" | "danger" | "default"; size?: "sm" | "lg" | "md"; icon?: boolean;
  children?: ReactNode;
  /** Busy: shows a spinner (replacing a leading icon), keeps the variant's full colours, sets aria-busy and ignores clicks. */
  loading?: boolean;
  /** Label to show while loading, e.g. "Saving…". Defaults to the normal children. */
  loadingLabel?: ReactNode;
};

/** Every button presses in (scale .97, 100 ms) on pointer-down. */
export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = "default", size = "md", icon, loading, loadingLabel, className = "", type = "button", children, disabled, ...rest }, ref) {
  const cls = ["btn", variant !== "default" && variant, size !== "md" && size, icon && "icon", loading && "loading", className].filter(Boolean).join(" ");
  const off = disabled || loading;
  return (
    <motion.button ref={ref} type={type} className={cls} disabled={off} aria-busy={loading || undefined}
      whileTap={off ? undefined : { scale: 0.97 }} transition={{ duration: 0.1 }} {...rest}>
      {loading && <span className="spin btn-spin" aria-hidden />}
      {loading && loadingLabel !== undefined ? loadingLabel : children}
    </motion.button>
  );
});
