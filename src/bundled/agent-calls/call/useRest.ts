import { useEffect, useState } from "react";
import { clockTime } from "./words";

/** "rests until 14:30" while the agent's account has no quota left, and
 * nothing once that time has passed. */
export function useRest(until: number | undefined): string | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === undefined) return;
    const left = until * 1000 - Date.now();
    if (left <= 0) return setNow(Date.now());
    const timer = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(timer);
  }, [until]);
  return until !== undefined && until * 1000 > now
    ? `rests until ${clockTime(until, now)}`
    : undefined;
}
