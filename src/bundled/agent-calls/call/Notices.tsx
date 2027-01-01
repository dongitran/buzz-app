/** Whatever does not go as it should, in words. */
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Call.module.css";
import type { CallState } from "./state";
import { endingNotice, troubleWords } from "./words";

/** From this many seconds before the end, the notice has to be seen. */
const SOON_S = 60;

/** What the person should know and may leave alone. */
function gentle(state: CallState, agent: string): string[] {
  const lines: string[] = [];
  const { ending } = state.reports;
  if (state.phase === "joining" && state.slow)
    lines.push(
      state.step === "microphone"
        ? "Allow the microphone in your browser to go on."
        : "This is taking longer than usual…",
    );
  if (state.reconnecting)
    lines.push("The connection is lost. Trying to get it back…");
  if (state.late && !state.heard) lines.push(`You can't hear ${agent} yet.`);
  if (ending && ending.seconds > SOON_S)
    lines.push(endingNotice(ending.seconds, ending.why));
  return lines;
}

export function Notices({
  state,
  onPlay,
}: {
  state: CallState;
  onPlay(): void;
}) {
  const agent = state.where?.agent.name ?? "the agent";
  const { ending, troubles } = state.reports;
  return (
    <>
      {ending && ending.seconds <= SOON_S && (
        <p role="alert" className="text-body text-danger">
          {endingNotice(ending.seconds, ending.why)}
        </p>
      )}
      {Object.entries(troubles).map(([part, until]) => (
        <p key={part} role="alert" className="text-body text-danger">
          {troubleWords(part, agent, until ?? undefined)}
        </p>
      ))}
      <div aria-live="polite">
        {gentle(state, agent).map((line) => (
          <p key={line} className="text-caption text-secondary">
            {line}
          </p>
        ))}
      </div>
      {state.blocked && (
        <div className={styles.controls}>
          <p role="alert" className="text-body">
            Your browser keeps the sound off.
          </p>
          <Button variant="primary" size="sm" onClick={onPlay}>
            Play sound
          </Button>
        </div>
      )}
    </>
  );
}
