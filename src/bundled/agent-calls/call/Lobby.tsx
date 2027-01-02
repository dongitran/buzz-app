/** The window before a call, and after it. */
import { lazy, Suspense, useEffect } from "react";
import {
  type Place,
  useMinutesLeft,
} from "../../../features/agent-calls/contracts";
import { knownOwnerName } from "../../../features/profiles/owner-label";
import { useProfiles } from "../../../features/relay/react";
import type { RelaySnapshot } from "../../../features/relay/service";
import type { RelaySession } from "../../../features/relay/session";
import { Button } from "../../../shared/design-system/ui/Button";
import { inCall } from "./agents";
import styles from "./Call.module.css";
import { CallHeader } from "./CallHeader";
import { Captions } from "./Captions";
import { useFaces } from "./faces";
import type { Agent } from "./host";
import { PickButton } from "./PickButton";
import type { PlaceBook } from "./places";
import type { Calls } from "./service";
import { type CallState, isOn, whereOf } from "./state";
import { useRest } from "./useRest";
import { minutesWords } from "./words";

const Afterwards = lazy(() => import("../board/Afterwards"));

type Props = {
  /** Opens another target of the app, as a thread or the boards of a call. */
  open(target: string): void;
  /** Whom the window is about; none while several could be called and none was. */
  agent: Agent | undefined;
  /** Who can be called in this channel. */
  places: readonly Place[];
  connection: RelaySnapshot;
  channelId: string;
  channelName: string | undefined;
  calls: Calls;
  book: PlaceBook;
  state: CallState;
  /** The state is that of a call of this channel. */
  here: boolean;
};

/** "Mai is in a call.", if a call with this agent goes on. */
function useWhoIsIn(
  session: RelaySession,
  viewer: string | undefined,
  place: Place | undefined,
): string | undefined {
  const people = place?.call?.people;
  const profiles = useProfiles(session.profiles, people ?? []);
  if (!people) return undefined;
  const name = (key: string) => knownOwnerName(profiles.get(key));
  return `${inCall(people, viewer ?? "", name)}.`;
}

/** What is worth knowing before a press. */
function useNotes(props: Props, place: Place | undefined): string[] {
  const { agent, places, connection, state, here } = props;
  const rest = useRest(place?.rests_until);
  const who = useWhoIsIn(connection.session, connection.viewer, place);
  const notes: string[] = [];
  if (!places.length) notes.push("Calls aren't available in this channel.");
  if (rest) notes.push(`${agent?.name} ${rest}.`);
  if (!here && isOn(state)) {
    const other = state.where?.channelName;
    const where = other ? `#${other}` : "another channel";
    notes.push(`You're in a call in ${where}. Calling here leaves it.`);
  }
  if (who) notes.push(who);
  return notes;
}

/** Calls an agent of this channel, inside the press that asked for it. */
function useCall({ connection, channelId, channelName, calls }: Props) {
  return (agent: Agent) => {
    const where = whereOf(connection, channelId, channelName, agent);
    if (where) calls.join(where);
  };
}

function Actions(props: Props & { place: Place | undefined }) {
  const { agent, place, places, connection, here, state } = props;
  const call = useCall(props);
  const rest = useRest(place?.rests_until);
  const minutes = useMinutesLeft();
  const another = places.some((item) => item.agent.pubkey !== agent?.pubkey);
  return (
    <div className={styles.actions}>
      {agent && place && !rest && (
        <Button
          variant="primary"
          disabled={minutes === 0}
          focusableWhenDisabled
          onClick={() => call(agent)}
        >
          {here && state.phase !== "idle" ? "Call again" : `Call ${agent.name}`}
        </Button>
      )}
      {another && connection.viewer && (
        <PickButton
          label={agent ? "Call another agent" : "Call an agent"}
          session={connection.session}
          viewer={connection.viewer}
          channelId={props.channelId}
          places={places}
          calls={props.calls}
          book={props.book}
          onPick={(picked) => call(picked.agent)}
        />
      )}
    </div>
  );
}

/** What the call that is over has left, if its card was written. */
function CameOut({ state, connection, open }: Props) {
  const { where, ticket, reports } = state;
  const { card } = reports;
  // The boards are in the community of the call, not in whichever one is open.
  if (!where || !ticket || !card || connection.origin !== where.relay)
    return null;
  return (
    <div className={styles.board}>
      <Suspense fallback={null}>
        <Afterwards
          key={ticket.call}
          session={connection.session}
          channelId={where.channelId}
          call={ticket.call}
          agent={ticket.agent}
          card={card}
          open={open}
        />
      </Suspense>
    </div>
  );
}

export function Lobby(props: Props) {
  const { agent, places, connection, state, here } = props;
  const ended = here ? state : undefined;
  const place = places.find((item) => item.agent.pubkey === agent?.pubkey);
  const captions = ended?.captions ?? [];
  const faces = useFaces(
    connection.session,
    agent ?? { pubkey: "", name: "Agent" },
    captions.map((heard) => heard.identity),
  );
  const notes = useNotes(props, place);
  const minutes = useMinutesLeft();
  const { calls } = props;
  // Loaded now, so that the press does not wait for it.
  useEffect(() => calls.prepare(), [calls]);
  return (
    <div className={styles.body}>
      {agent && (
        <CallHeader name={agent.name} picture={faces(agent.pubkey).picture} />
      )}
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
      <Actions {...props} place={place} />
      {minutes !== undefined && (ended || minutes === 0) && (
        <p className="text-caption text-secondary">{minutesWords(minutes)}</p>
      )}
      {ended && <CameOut {...props} />}
      {captions.length > 0 && (
        <Captions
          captions={captions}
          faces={faces}
          viewer={connection.viewer}
        />
      )}
    </div>
  );
}
