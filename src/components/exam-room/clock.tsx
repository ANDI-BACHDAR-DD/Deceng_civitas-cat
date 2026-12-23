"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const WARN_AT = [10, 5, 1];
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Shows the time the server said was left. It counts on the browser's monotonic clock, so changing the time of the
 * computer changes nothing, and the server decides in any case.
 */
export function Clock({ deadline, onZero, className }: { deadline: number; onZero: () => void; className?: string }) {
  const [left, setLeft] = useState(() => Math.max(0, deadline - performance.now()));
  const [warning, setWarning] = useState("");
  const previous = useRef(left);
  const zero = useEffectEvent(onZero);

  useEffect(() => {
    let done = false;
    const tick = () => {
      const now = Math.max(0, deadline - performance.now());
      const passed = WARN_AT.find((m) => previous.current > m * 60_000 && now <= m * 60_000);
      if (passed) setWarning(`Sisa waktu ${passed} menit.`);
      previous.current = now;
      setLeft(now);
      if (now === 0 && !done) {
        done = true;
        zero();
      }
    };
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [deadline]);

  const seconds = Math.ceil(left / 1000);
  const text = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return (
    <>
      <span role="timer" aria-label={`Sisa waktu ${text}`} className={cn("num rounded-md px-3 py-1 text-2xl font-bold", seconds <= 60 ? "bg-danger text-white" : seconds <= 300 ? "bg-part" : "bg-pencil text-white", className)}>{text}</span>
      <span role="status" className="sr-only">{warning}</span>
    </>
  );
}
