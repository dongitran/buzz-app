/** The card that stands for a call in its channel: who is in it, how long it
 * lasts or has lasted, `Join` for whoever may, and `Open board`. */
import { useEffect, useState } from "react";
import {
  type CallPayload,
  callTarget,
  usePlace,
} from "../../../features/agent-calls/contracts";
import type { TargetOpener } from "../../../features/conversation/contracts";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { useProfiles, useRelayConnection } from "../../../features/relay/react";
import type { RelayData } from "../../../features/relay/service";
import { avatarMedia } from "../../../shared/avatar-source";
import { formatItemTimestamp } from "../../../shared/datetime";
import { PhoneEndIcon, PhoneIcon } from "../../../shared/design-system/icons";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import { Button } from "../../../shared/design-system/ui/Button";
import { formatPublicKey } from "../../../shared/identity/public-key";
import styles from "./Board.module.css";
import { cardSentence, cardState, lasted, listed, messageCall } from "./call";
import { boardTarget } from "./target";

/** `isGoingOn` counts a card over this long after it expires. */
const CLOCK_SLACK = 60;
/** How many pictures a card has room for. */
const PICTURES = 6;

type Props = TargetOpener &
  Readonly<{ message: ChannelMessage; relay: RelayData }>;

/** Draws the card again at the moment when a call that says nothing is over. */
function useLookAtExpiry(call: CallPayload) {
  const [, look] = useState(0);
  const over =
    call.state === "live"
      ? (call.expires + CLOCK_SLACK) * 1000 + 1000
      : undefined;
  useEffect(() => {
    if (over === undefined || over <= Date.now()) return;
    const timer = setTimeout(
      () => look((last) => last + 1),
      Math.min(over - Date.now(), 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
  }, [over]);
}

function usePeople(relay: RelayData, pubkeys: readonly string[]) {
  const { session } = useRelayConnection(relay);
  const profiles = useProfiles(session.profiles, pubkeys);
  return (pubkey: string) => {
    const profile = profiles.get(pubkey);
    return {
      name: profile?.name || formatPublicKey(pubkey) || "Someone",
      picture: avatarMedia(profile?.picture, session.media),
    };
  };
}

function Pictures({
  people,
}: {
  people: readonly {
    pubkey: string;
    name: string;
    picture?: string | undefined;
  }[];
}) {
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

function Card({
  call,
  message,
  canOpen,
  open,
  relay,
}: Props & { call: CallPayload }) {
  useLookAtExpiry(call);
  const { origin } = useRelayConnection(relay);
  const place = usePlace(origin, message.channelId);
  const now = Math.floor(Date.now() / 1000);
  const { going, length, people } = cardState(call, now);
  const person = usePeople(relay, [call.agent, ...people]);
  const agent = person(call.agent).name;
  const there = people.map((pubkey) => ({ pubkey, ...person(pubkey) }));
  const names = there.map((p) => p.name);
  const since = formatItemTimestamp(call.started, { withTime: true });
  const join = callTarget(message.channelId, true);
  const board = boardTarget({
    channelId: message.channelId,
    card: message.id,
  });
  const sentence = cardSentence({
    agent,
    going,
    since,
    length,
    people: names,
  });
  return (
    <article className={styles.card} aria-label={sentence}>
      <span className={styles.icon} aria-hidden="true">
        {going ? <PhoneIcon size={22} /> : <PhoneEndIcon size={22} />}
      </span>
      <div className={styles.details} aria-hidden="true">
        <strong>Call with {agent}</strong>
        <span className={styles.when}>
          {going
            ? `In progress since ${since}`
            : length === undefined
              ? "Call ended"
              : `Ended · ${lasted(length)}`}
        </span>
        {there.length > 0 && (
          <span className={styles.there}>
            <Pictures people={there} />
            <span className={styles.names}>{listed(names)}</span>
          </span>
        )}
      </div>
      <div className={styles.actions}>
        {going && place?.agent.pubkey === call.agent && canOpen(join) && (
          <Button variant="subtle" size="sm" onClick={() => open(join)}>
            Join
          </Button>
        )}
        {canOpen(board) && (
          <Button variant="subtle" size="sm" onClick={() => open(board)}>
            Open board
          </Button>
        )}
      </div>
    </article>
  );
}

export function CallCard(props: Props) {
  const call = messageCall(props.message);
  return call ? <Card {...props} call={call} /> : null;
}
