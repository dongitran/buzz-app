/** Whatever does not go as it should, in words. */
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Call.module.css";
import { type CallState, statusOf } from "./state";
import { endingNotice, troubleWords } from "./words";

/** From this many seconds before the end, the notice has to be seen. */
const SOON_S = 60;

/** What the person should know and may leave alone. */
function gentle(state: CallState, agent: string): string[] {
  const lines: string[] = [];
  const { ending } = state.reports;
  const waiting = joiningWords(state);
  if (waiting) lines.push(waiting);
  if (state.unheard) lines.push(`${agent} can't hear you yet.`);
  if (state.micLost)
    lines.push("Your microphone stopped. Connect one, then press Unmute.");
  // Unless the status line says it already.
  if (state.talkingMuted && statusOf(state) !== "You're muted")
    lines.push("You're muted.");
  if (state.late && !state.heard) lines.push(`You can't hear ${agent} yet.`);
  if (ending && ending.seconds > SOON_S)
    lines.push(endingNotice(ending.seconds, ending.why));
  return lines;
}

/** What joining waits for: said at once while the browser asks its question. */
function joiningWords(state: CallState): string | undefined {
  if (state.phase !== "joining") return undefined;
  if (state.asking || (state.slow && state.step === "microphone"))
    return "Allow the microphone in your browser to go on.";
  return state.slow ? "This is taking longer than usual…" : undefined;
}

export function Notices({
  state,
  quiet,
  onPlay,
}: {
  state: CallState;
  /** The microphone is open: a screen reader must not talk into it. */
  quiet: boolean;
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
      <div aria-live={quiet ? "off" : "polite"}>
        {gentle(state, agent).map((line) => (
          <p key={line} className="text-caption text-secondary">
            {line}
          </p>
        ))}
      </div>
      {state.blocked && (
        <div className={styles.actions}>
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
