/** What is said, as it is said. A screen reader does not read it out by itself:
 * it would talk over the agent. */
import { useLayoutEffect, useRef, useState, type UIEvent } from "react";
import { ArrowDownIcon } from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Call.module.css";
import type { Faces } from "./faces";
import type { LeftOut } from "./leftOut";
import { type Heard, pubkeyOf } from "./live";

/** As close to the end as this still counts as reading the newest words. */
const NEAR_PX = 40;

type Turn = Readonly<{ identity: string; lines: readonly Heard[] }>;

/** The sentences of one speaker that follow each other, as one turn. */
function turnsOf(captions: readonly Heard[]): Turn[] {
  const turns: { identity: string; lines: Heard[] }[] = [];
  for (const heard of captions) {
    const last = turns.at(-1);
    // Who comes back has another identity and is the same speaker.
    if (last && pubkeyOf(last.identity) === pubkeyOf(heard.identity))
      last.lines.push(heard);
    else turns.push({ identity: heard.identity, lines: [heard] });
  }
  return turns;
}

/** Words that the agent did not take as meant for it, with the way to ask them
 * all the same. */
function Left({
  left,
  agent,
  onAsk,
}: {
  left: LeftOut;
  agent: string;
  onAsk(id: string): void;
}) {
  return (
    <div className={styles.left}>
      <p className="text-caption text-secondary">{left.text}</p>
      {left.gone ? (
        <p className="text-caption text-secondary">Too late to ask that now.</p>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => onAsk(left.id)}>
          Ask {agent} this
        </Button>
      )}
    </div>
  );
}

/** Keeps the newest words in view until somebody scrolls up to read. */
function useNewest(captions: readonly Heard[], more: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [away, setAway] = useState(false);
  useLayoutEffect(() => {
    void captions;
    void more;
    if (box.current && follow.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [captions, more]);
  const onScroll = ({ currentTarget }: UIEvent<HTMLDivElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = currentTarget;
    follow.current = scrollHeight - scrollTop - clientHeight < NEAR_PX;
    setAway(!follow.current);
  };
  const newest = () => {
    follow.current = true;
    setAway(false);
    if (!box.current) return;
    box.current.scrollTop = box.current.scrollHeight;
    // The button that was pressed is gone now.
    box.current.focus({ preventScroll: true });
  };
  return { box, away, onScroll, newest };
}

export function Captions({
  captions,
  faces,
  viewer,
  agent = "the agent",
  leftOut = [],
  onAsk,
}: {
  captions: readonly Heard[];
  faces: Faces;
  /** Whose words are the person's own. */
  viewer: string | undefined;
  agent?: string;
  leftOut?: readonly LeftOut[];
  onAsk?: (id: string) => void;
}) {
  const { box, away, onScroll, newest } = useNewest(captions, leftOut);
  return (
    <div className={styles.transcript}>
      <div
        ref={box}
        className={styles.captions}
        role="log"
        aria-live="off"
        aria-label="Captions"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard has to reach the text to scroll it
        tabIndex={0}
        onScroll={onScroll}
      >
        {turnsOf(captions).map((turn) => {
          const name = faces(turn.identity).name;
          return (
            <div
              key={turn.lines[0]?.segment}
              className={styles.turn}
              data-own={pubkeyOf(turn.identity) === viewer || undefined}
              data-speaker={name}
            >
              <span className="text-caption text-secondary">{name}</span>{" "}
              {turn.lines.map((heard) => (
                <p key={heard.segment} className="text-body">
                  {heard.text}
                </p>
              ))}
            </div>
          );
        })}
        {onAsk &&
          leftOut.map((left) => (
            <Left key={left.id} left={left} agent={agent} onAsk={onAsk} />
          ))}
      </div>
      {away && (
        <div className={styles.latest}>
          <Button size="sm" variant="primary" onClick={newest}>
            <ArrowDownIcon size={16} aria-hidden="true" />
            Latest
          </Button>
        </div>
      )}
    </div>
  );
}
