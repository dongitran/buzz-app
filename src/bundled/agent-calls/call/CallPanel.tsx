/** The window of a call. */
import { useSyncExternalStore } from "react";
import { statusOf } from "./state";
import type { Calls } from "./service";

export function CallPanel({ calls }: { calls: Calls }) {
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  return (
    <section aria-label={`Call with ${state.where?.agent.name ?? "agent"}`}>
      <p role="status">{statusOf(state)}</p>
      <p>{state.message}</p>
      <button type="button" onClick={() => calls.leave()}>
        Leave
      </button>
    </section>
  );
}
