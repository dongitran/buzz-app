/** The window before a call, and after it. */
import type { RelaySession } from "../../../features/relay/session";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Call.module.css";
import { Captions } from "./Captions";
import { useFaces } from "./faces";
import type { Agent } from "./host";
import type { CallState } from "./state";

type Props = {
  agent: Agent;
  session: RelaySession;
  /** The call of this channel that is over or did not start. */
  ended: CallState | undefined;
  notes: readonly string[];
  /** Absent when the person may not call here. */
  onJoin: (() => void) | undefined;
};

export function Lobby({ agent, session, ended, notes, onJoin }: Props) {
  const captions = ended?.captions ?? [];
  const faces = useFaces(
    session,
    agent,
    captions.map((heard) => heard.identity),
  );
  return (
    <>
      <header className={styles.header}>
        <Avatar
          shape="squircle"
          src={faces(agent.pubkey).picture}
          fallback={agent.name}
          alt=""
        />
        <h2 className="text-label">{agent.name}</h2>
      </header>
      {ended?.message && (
        <p
          role={ended.phase === "failed" ? "alert" : "status"}
          className="text-body"
        >
          {ended.message}
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="text-body text-secondary">
          {note}
        </p>
      ))}
      {onJoin && (
        <div className={styles.controls}>
          <Button variant="primary" onClick={onJoin}>
            Join
          </Button>
        </div>
      )}
      {captions.length > 0 && <Captions captions={captions} faces={faces} />}
    </>
  );
}
