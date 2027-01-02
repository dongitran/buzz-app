/** Who is in the call with the person, small, in a line that wraps. */
import { MicrophoneSlashIcon } from "../../../shared/design-system/icons";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import styles from "./Call.module.css";
import type { Faces } from "./faces";
import type { Person } from "./live";

export function People({
  people,
  faces,
}: {
  people: readonly Person[];
  faces: Faces;
}) {
  return (
    <ul className={styles.people} aria-label="People in the call">
      {people.map((person) => {
        const { name, picture, agent } = faces(person.identity);
        // An agent without sound is not somebody who has muted themselves.
        const muted = person.muted && !person.speaking && !agent;
        return (
          <li key={person.identity} className={styles.person}>
            <span
              className={styles.face}
              data-speaking={person.speaking || undefined}
            >
              <Avatar
                size="small"
                shape={agent ? "squircle" : "circle"}
                src={picture}
                fallback={name}
                alt=""
              />
            </span>
            <span className={`${styles.name} text-body-sm`}>
              {person.you ? `${name} (you)` : name}
            </span>
            {muted && <MicrophoneSlashIcon size={14} aria-hidden="true" />}
            {(person.speaking || muted) && (
              <span className="sr-only">{muted ? "Muted" : "Speaking"}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
