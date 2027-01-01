import { Avatar } from "../../../shared/design-system/ui/Avatar";
import styles from "./Call.module.css";
import type { Faces } from "./faces";
import type { Person } from "./live";

function doing(person: Person, agent: boolean): string | undefined {
  if (person.speaking) return "Speaking";
  // An agent without sound is not somebody who has muted themselves.
  return person.muted && !agent ? "Muted" : undefined;
}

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
        const now = doing(person, agent);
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
            <span className="text-body">
              {person.you ? `${name} (you)` : name}
            </span>
            {now && <span className="text-caption text-secondary">{now}</span>}
          </li>
        );
      })}
    </ul>
  );
}
