/** The window of the call of one channel. */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  callTarget,
  type Place,
  parseCallTarget,
  usePlaces,
} from "../../../features/agent-calls/contracts";
import type { PanelProps } from "../../../features/panels/service";
import { useRelayConnection } from "../../../features/relay/react";
import type { RelayData, RelaySnapshot } from "../../../features/relay/service";
import styles from "./Call.module.css";
import type { FocusBack } from "./focus";
import { Lobby } from "./Lobby";
import { Room } from "./Room";
import type { Calls } from "./service";
import { type CallState, isHere, isOn, type Where } from "./state";
import { useRest } from "./useRest";

type Props = PanelProps & {
  calls: Calls;
  relay: RelayData;
  focusBack: FocusBack;
};

/** What joining from this window would call, if the person may. */
function useWhere(
  connection: RelaySnapshot,
  channelId: string,
  place: Place | undefined,
  channelName: string | undefined,
): Where | undefined {
  const { origin, viewer, session } = connection;
  const name =
    channelName ??
    session.channels.list().channels.find((item) => item.id === channelId)
      ?.name ??
    "";
  return useMemo(
    () =>
      place && origin && viewer
        ? {
            viewer,
            relay: origin,
            channelId,
            channelName: name,
            agent: place.agent,
          }
        : undefined,
    [place, origin, viewer, channelId, name],
  );
}

function notesFor(
  state: CallState,
  here: boolean,
  place: Place | undefined,
  rest: string | undefined,
): string[] {
  const notes: string[] = [];
  if (!place) notes.push("Calls aren't available in this channel.");
  if (place && rest) notes.push(`${place.agent.name} ${rest}.`);
  if (!here && isOn(state)) {
    const other = state.where?.channelName;
    const where = other ? `#${other}` : "another channel";
    notes.push(`You're in a call in ${where}. Joining here leaves it.`);
  }
  return notes;
}

/** Joins when the window is opened to do so, as from the card of a call. */
function useJoinOnOpen(
  calls: Calls,
  where: Where | undefined,
  context: Props["context"],
): void {
  useEffect(() => {
    if (!where) return;
    calls.join(where);
    // The tab stays as the plain window: showing it again must not call.
    context?.open(callTarget(where.channelId));
  }, [calls, where, context]);
}

export function CallPanel(props: Props) {
  const { context, calls, relay, focusBack } = props;
  const wanted = parseCallTarget(props.target);
  const channelId = wanted?.channelId ?? "";
  const connection = useRelayConnection(relay);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const places = usePlaces(connection.origin, channelId);
  const here = isHere(
    state,
    connection.origin ?? state.where?.relay,
    channelId,
  );
  const placeOfAgent = (pubkey: string | undefined) =>
    places.find((place) => place.agent.pubkey === pubkey);
  const called = here ? state.where?.agent : undefined;
  const place = called ? placeOfAgent(called.pubkey) : places[0];
  const opened = placeOfAgent(wanted?.agent);
  const rest = useRest(place?.rests_until);
  const name = props.channelContext?.channelName;
  const where = useWhere(connection, channelId, place, name);
  // An agent whose account rests can't answer: no call is offered.
  const callable = rest ? undefined : where;
  const asked = useWhere(connection, channelId, opened, name);
  const openedRests = useRest(opened?.rests_until);
  useJoinOnOpen(calls, openedRests ? undefined : asked, context);
  const agent = called ?? place?.agent;
  const leave = () => {
    calls.leave();
    focusBack.to(channelId);
  };
  return (
    <section
      className={styles.panel}
      aria-label={`Call with ${agent?.name ?? "the agent"}`}
    >
      {agent && here && isOn(state) ? (
        <Room
          calls={calls}
          state={state}
          agent={agent}
          connection={connection}
          onLeave={leave}
        />
      ) : (
        <Lobby
          agent={agent ?? { pubkey: "", name: "Agent" }}
          session={connection.session}
          ended={here ? state : undefined}
          notes={notesFor(state, here, place, rest)}
          onJoin={callable && (() => calls.join(callable))}
        />
      )}
    </section>
  );
}
