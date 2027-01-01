/** The window while a call starts or goes on. */
import { lazy, Suspense } from "react";
import { usePanelShown } from "../../../features/panels/pane-shown";
import type { RelaySnapshot } from "../../../features/relay/service";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import { Captions } from "./Captions";
import styles from "./Call.module.css";
import { Controls } from "./Controls";
import { Elapsed } from "./Elapsed";
import { useFaces } from "./faces";
import type { Agent } from "./host";
import { Notices } from "./Notices";
import { People } from "./People";
import type { Calls } from "./service";
import { type CallState, statusOf } from "./state";
import { useLeaveFocus } from "./useLeaveFocus";

const Board = lazy(() => import("../board/Board"));

export function Room({
  calls,
  state,
  agent,
  connection,
  onLeave,
}: {
  calls: Calls;
  state: CallState;
  agent: Agent;
  connection: RelaySnapshot;
  onLeave(): void;
}) {
  const { session } = connection;
  const faces = useFaces(
    session,
    agent,
    state.people.map((person) => person.identity),
  );
  const leaveRef = useLeaveFocus(state.phase, usePanelShown());
  const live = state.phase === "live";
  return (
    <>
      <header className={styles.header}>
        <Avatar
          shape="squircle"
          src={faces(agent.pubkey).picture}
          fallback={agent.name}
          alt=""
        />
        <div className={styles.title}>
          <h2 className="text-title">{agent.name}</h2>
          <p role="status" className="text-body text-secondary">
            {statusOf(state)}
          </p>
        </div>
        {live && <Elapsed since={state.since} />}
      </header>
      <Notices state={state} onPlay={() => void calls.play()} />
      {live && <People people={state.people} faces={faces} />}
      <CallBoard calls={calls} state={state} connection={connection} />
      <Captions captions={state.captions} faces={faces} />
      <Controls
        calls={calls}
        state={state}
        leaveRef={leaveRef}
        onLeave={onLeave}
      />
    </>
  );
}

function CallBoard({
  calls,
  state,
  connection,
}: {
  calls: Calls;
  state: CallState;
  connection: RelaySnapshot;
}) {
  const { where, ticket, reports } = state;
  // The boards are in the community of the call, not in whichever one is open.
  if (!ticket || !where || connection.origin !== where.relay) return null;
  return (
    <div className={styles.board}>
      <Suspense fallback={null}>
        <Board
          session={connection.session}
          channelId={where.channelId}
          call={ticket.call}
          agent={ticket.agent}
          card={reports.card}
          announced={reports.board}
          pointer={reports.pointer}
          onShown={(result) => calls.shown(result)}
        />
      </Suspense>
    </div>
  );
}
