/** What the card of a call says about it: what it was about, how long it
 * lasted, who was there, and what came out of it. */
import { PhoneEndIcon, PhoneIcon } from "../../../shared/design-system/icons";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import styles from "./Board.module.css";
import { lasted, listed } from "./call";

/** How many pictures a card has room for. */
const PICTURES = 6;

export type Person = Readonly<{
  pubkey: string;
  name: string;
  picture?: string | undefined;
}>;

export type Told = Readonly<{
  agent: string;
  going: boolean;
  since: string;
  length: number | undefined;
  people: readonly Person[];
  topic: string | undefined;
}>;

function when({ going, since, length, people }: Told): string {
  // The card still says `live`, and nobody is left on it.
  if (going) return people.length ? `In progress since ${since}` : "Ending…";
  return length === undefined ? "Call ended" : `Ended · ${lasted(length)}`;
}

function Pictures({ people }: { people: readonly Person[] }) {
  return (
    <span className={styles.pictures}>
      {people.slice(0, PICTURES).map((person) => (
        <Avatar
          key={person.pubkey}
          src={person.picture}
          alt=""
          fallback={person.name}
          size="compact"
        />
      ))}
    </span>
  );
}

/** The card's name says the same to a screen reader. */
export function Summary(told: Told) {
  const { agent, going, people, topic } = told;
  return (
    <div className={styles.summary} aria-hidden="true">
      <span className={styles.icon}>
        {going ? <PhoneIcon size={22} /> : <PhoneEndIcon size={22} />}
      </span>
      <div className={styles.details}>
        <strong>{topic ?? `Call with ${agent}`}</strong>
        <span className={styles.when}>
          {topic ? `${agent} · ${when(told)}` : when(told)}
        </span>
        {people.length > 0 && (
          <span className={styles.there}>
            <Pictures people={people} />
            <span className={styles.names}>
              {listed(people.map((person) => person.name))}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

/** What was found out or decided, and what is still open. */
export function Outcome({
  recap,
  open,
}: {
  recap: string | undefined;
  open: readonly string[] | undefined;
}) {
  if (!recap && !open?.length) return null;
  return (
    <div className={styles.outcome}>
      {recap && <p>{recap}</p>}
      {!!open?.length && (
        <>
          <span className={styles.when} aria-hidden="true">
            Still open
          </span>
          <ul aria-label="Still open">
            {open.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
