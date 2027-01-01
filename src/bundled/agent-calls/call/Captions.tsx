/** What is said, as it is said. A screen reader does not read it out by itself:
 * it would talk over the agent. */
import { useLayoutEffect, useRef, type UIEvent } from "react";
import styles from "./Call.module.css";
import type { Faces } from "./faces";
import type { Heard } from "./live";

/** As close to the end as this still counts as reading the newest words. */
const NEAR_PX = 40;

export function Captions({
  captions,
  faces,
}: {
  captions: readonly Heard[];
  faces: Faces;
}) {
  const box = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    void captions;
    if (box.current && follow.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [captions]);
  const scrolled = ({ currentTarget }: UIEvent<HTMLDivElement>) => {
    const { scrollHeight, scrollTop, clientHeight } = currentTarget;
    follow.current = scrollHeight - scrollTop - clientHeight < NEAR_PX;
  };
  return (
    <div
      ref={box}
      className={styles.captions}
      role="log"
      aria-live="off"
      aria-label="Captions"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard has to reach the text to scroll it
      tabIndex={0}
      onScroll={scrolled}
    >
      {captions.map((heard) => (
        <p key={heard.segment} className="text-body">
          <span className="text-caption text-secondary">
            {faces(heard.identity).name}
          </span>{" "}
          {heard.text}
        </p>
      ))}
    </div>
  );
}
