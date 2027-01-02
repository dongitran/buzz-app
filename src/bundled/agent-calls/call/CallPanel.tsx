/** The window of the call of one channel. */
import { useEffect, useRef, useSyncExternalStore } from "react";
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
import type { PlaceBook } from "./places";
import { Room } from "./Room";
import type { Calls } from "./service";
import { isHere, isOn, whereOf } from "./state";
import { useRest } from "./useRest";

type Props = PanelProps & {
  calls: Calls;
  book: PlaceBook;
  relay: RelayData;
  focusBack: FocusBack;
};

/** Joins when the window is opened to do so, as from the card of a call. */
function useJoinOnOpen(
  { calls, context, target, channelContext }: Props,
  places: readonly Place[],
  connection: RelaySnapshot,
): void {
  const wanted = parseCallTarget(target);
  const opened = places.find((place) => place.agent.pubkey === wanted?.agent);
  // An agent whose account rests can't answer.
  const rest = useRest(opened?.rests_until);
  const where =
    wanted && opened && !rest
      ? whereOf(
          connection,
          wanted.channelId,
          channelContext?.channelName,
          opened.agent,
        )
      : undefined;
  // Once for each opening: a new answer of the service must not call again.
  const joined = useRef(false);
  useEffect(() => {
    if (!wanted?.agent) joined.current = false;
    if (!where || joined.current) return;
    joined.current = true;
    calls.join(where);
    // The tab stays as the plain window: showing it again must not call.
    context?.open(callTarget(where.channelId));
  }, [calls, wanted?.agent, where, context]);
}

export function CallPanel(props: Props) {
  const { calls, book, relay, focusBack } = props;
  const channelId = parseCallTarget(props.target)?.channelId ?? "";
  const connection = useRelayConnection(relay);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const places = usePlaces(connection.origin, channelId);
  const here = isHere(
    state,
    connection.origin ?? state.where?.relay,
    channelId,
  );
  useJoinOnOpen(props, places, connection);
  const over = state.phase === "over" || state.phase === "failed";
  // What is left of today's minutes has changed with the call.
  useEffect(() => {
    if (over) book.refresh();
  }, [book, over]);
  // The agent of the call of this channel, or the only one there is.
  const agent =
    (here ? state.where?.agent : undefined) ??
    (places.length === 1 ? places[0]?.agent : undefined);
  const leave = () => {
    calls.leave();
    focusBack.to(channelId);
  };
  return (
    <section
      className={styles.panel}
      aria-label={`Call with ${agent?.name ?? "an agent"}`}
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
          agent={agent}
          places={places}
          connection={connection}
          channelId={channelId}
          channelName={props.channelContext?.channelName}
          calls={calls}
          book={book}
          state={state}
          here={here}
          open={(target) => props.context?.open(target)}
        />
      )}
    </section>
  );
}
