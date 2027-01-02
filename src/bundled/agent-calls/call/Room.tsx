/** The window while a call starts or goes on. */
import { lazy, Suspense } from "react";
import { usePanelShown } from "../../../features/panels/pane-shown";
import type { RelaySnapshot } from "../../../features/relay/service";
import styles from "./Call.module.css";
import { CallHeader, type Ring } from "./CallHeader";
import { Captions } from "./Captions";
import { Controls } from "./Controls";
import { Elapsed } from "./Elapsed";
import { useFaces } from "./faces";
import type { Agent } from "./host";
import { pubkeyOf } from "./live";
import { Notices } from "./Notices";
import { People } from "./People";
import type { Calls } from "./service";
import { atWork, type CallState, statusOf } from "./state";
import { useMuteFocus } from "./useMuteFocus";

const Board = lazy(() => import("../board/Board"));

type Props = {
  calls: Calls;
  state: CallState;
  agent: Agent;
  connection: RelaySnapshot;
  onLeave(): void;
};

function ringOf(state: CallState): Ring {
  if (state.phase === "joining" || !state.takenIn) return "thinking";
  return (!state.silenced && atWork(state)) || "listening";
}

/** Who is there besides the agent, when somebody besides the person is. */
function company(state: CallState, agent: Agent) {
  const people = state.people.filter(
    (person) => pubkeyOf(person.identity) !== agent.pubkey,
  );
  return people.some((person) => !person.you) ? people : [];
}

export function Room({ calls, state, agent, connection, onLeave }: Props) {
  const { session } = connection;
  const faces = useFaces(
    session,
    agent,
    state.people.map((person) => person.identity),
  );
  const muteRef = useMuteFocus(state.phase, usePanelShown());
  const live = state.phase === "live";
  // While the microphone is open, a screen reader says nothing by itself.
  const quiet = (live || state.recording) && !state.muted;
  const others = live ? company(state, agent) : [];
  return (
    <>
      <div className={styles.body}>
        <CallHeader
          name={agent.name}
          picture={faces(agent.pubkey).picture}
          status={statusOf(state)}
          quiet={quiet}
          ring={ringOf(state)}
        >
          {live && <Elapsed since={state.since} />}
        </CallHeader>
        <Notices state={state} quiet={quiet} onPlay={() => void calls.play()} />
        {others.length > 0 && <People people={others} faces={faces} />}
        <CallBoard calls={calls} state={state} connection={connection} />
        <Captions
          captions={state.captions}
          faces={faces}
          viewer={state.where?.viewer}
          agent={agent.name}
          leftOut={state.leftOut}
          onAsk={(id) => void calls.askAnyway(id)}
        />
      </div>
      <div className={styles.dock}>
        <Controls
          calls={calls}
          state={state}
          muteRef={muteRef}
          onLeave={onLeave}
        />
      </div>
    </>
  );
}

function CallBoard({
  calls,
  state,
  connection,
}: Pick<Props, "calls" | "state" | "connection">) {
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
