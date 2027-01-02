/** The agents that can be called here, one button each. */
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useMinutesLeft } from "../../../features/agent-calls/contracts";
import { SearchField } from "../../../shared/design-system/ui/SearchField";
import { finds, type Group, keyOf, type Row, SEARCH_FROM } from "./agents";
import styles from "./AgentList.module.css";
import { AgentRow } from "./AgentRow";
import { moveAmongRows } from "./rowKeys";
import type { useAgentRows } from "./useAgentRows";
import { minutesWords } from "./words";

const TITLES: Record<Group, string> = {
  yours: "Your agents",
  others: "Other agents",
};

type Props = {
  agents: ReturnType<typeof useAgentRows>;
  /** What is said first, such as that a call is on elsewhere. */
  note: string | undefined;
  onPick(row: Row): void;
};

export function AgentList({ agents, note, onPick }: Props) {
  const { rows, silent } = agents;
  const minutes = useMinutesLeft();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLElement>(null);
  const found = rows.filter((row) => finds(row, query));
  const both = new Set(rows.map((row) => row.group)).size > 1;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) =>
    moveAmongRows(event, search.current);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys move among the buttons inside, which take them.
    <div className={styles.list} onKeyDown={onKeyDown}>
      {note && <p className={styles.line}>{note}</p>}
      {rows.length >= SEARCH_FROM && (
        <SearchField
          variant="capsule"
          inputRef={search}
          label="Find an agent"
          placeholder="Find an agent"
          value={query}
          onValueChange={setQuery}
        />
      )}
      {(["yours", "others"] as const).map((group) => (
        <Rows
          key={group}
          title={both ? TITLES[group] : undefined}
          rows={found.filter((row) => row.group === group)}
          agents={agents}
          off={minutes === 0}
          onPick={onPick}
        />
      ))}
      {!found.length && (
        <p className={styles.line} role="status">
          No agent matches.
        </p>
      )}
      {silent > 0 && (
        <p className={styles.line}>
          {silent === 1
            ? "1 other agent here can’t take calls."
            : `${silent} other agents here can’t take calls.`}
        </p>
      )}
      {minutes !== undefined && (
        <p className={styles.line}>{minutesWords(minutes)}</p>
      )}
    </div>
  );
}

function Rows({
  title,
  rows,
  agents,
  off,
  onPick,
}: {
  title: string | undefined;
  rows: readonly Row[];
  agents: Props["agents"];
  off: boolean;
  onPick: Props["onPick"];
}) {
  const id = useId();
  if (!rows.length) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, these are actions.
    <div
      className={styles.rows}
      role="group"
      aria-labelledby={title ? id : undefined}
    >
      {title && (
        <p id={id} className={`${styles.title} text-caption`}>
          {title}
        </p>
      )}
      {rows.map((row) => (
        <AgentRow
          key={keyOf(row)}
          row={row}
          // A title has said whose they are.
          owner={title && row.group === "yours" ? undefined : row.owner}
          picture={agents.picture(keyOf(row))}
          inCall={row.place.call && agents.inCall(row.place.call.people)}
          off={off}
          onPick={onPick}
        />
      ))}
    </div>
  );
}
