"use client";
import { useEffect, useState } from "react";
import { net, type Net } from "@/lib/api";
import { Icon } from "./Icon";

/** A small pill in the bottom-left corner while the device is offline or JIA's server answers slowly. */
export function NetBanner() {
  const [n, setN] = useState<Net>("ok");
  useEffect(() => { setN(net.now()); return net.on(setN); }, []);
  if (n === "ok") return null;
  return (
    <div className={`net-banner ${n}`} role="status" aria-live="polite">
      <Icon name="alert" size={13} />
      {n === "offline" ? "Offline. Your answers are kept." : "Slow connection, still working…"}
    </div>
  );
}
