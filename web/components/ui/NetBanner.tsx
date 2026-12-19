"use client";
import { useEffect, useState } from "react";
import { net, type Net } from "@/lib/api";
import { Icon } from "./Icon";

/** A strip at the top while the device is offline or JIA's server answers slowly. */
export function NetBanner() {
  const [n, setN] = useState<Net>("ok");
  useEffect(() => { setN(net.now()); return net.on(setN); }, []);
  if (n === "ok") return null;
  return (
    <div className={`net-banner ${n}`} role="status" aria-live="polite">
      <Icon name="alert" size={16} />
      {n === "offline" ? "You're offline. Your answers are kept; JIA carries on when you're back online."
        : "Slow connection. JIA is still working; please hang on."}
    </div>
  );
}
