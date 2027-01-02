/** The card that stands for a call in its channel: who is in it, how long it
 * lasts or has lasted and what came out of it, `Join` for whoever may, and the
 * way to its transcript and its boards. */
import { useEffect, useState } from "react";
import {
  type CallPayload,
  callTarget,
  usePlaces,
} from "../../../features/agent-calls/contracts";
import type { TargetOpener } from "../../../features/conversation/contracts";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { useProfiles, useRelayConnection } from "../../../features/relay/react";
import type { RelayData } from "../../../features/relay/service";
import { avatarMedia } from "../../../shared/avatar-source";
import { formatItemTimestamp } from "../../../shared/datetime";
import { PhoneEndIcon } from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import { formatPublicKey } from "../../../shared/identity/public-key";
import styles from "./Board.module.css";
import {
  cardSentence,
  cardState,
  isUnanswered,
  lasted,
  messageCall,
} from "./call";
import { Outcome, Summary } from "./CardSummary";
import { boardTarget, threadLink } from "./target";

/** `isGoingOn` counts a card over this long after it expires. */
const CLOCK_SLACK = 60;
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

/** What the card says now: the names, and whether the call goes on. */
function useCard(
  call: CallPayload,
  { message, relay }: Pick<Props, "message" | "relay">,
) {
  useLookAtExpiry(call);
  const { origin } = useRelayConnection(relay);
  const places = usePlaces(origin, message.channelId);
  const { going, length, people } = cardState(
    call,
    Math.floor(Date.now() / 1000),
  );
  const person = usePeople(relay, [call.agent, ...people]);
  const agent = person(call.agent).name;
  const there = people.map((pubkey) => ({ pubkey, ...person(pubkey) }));
  const since = formatItemTimestamp(call.started, { withTime: true });
  const sentence = cardSentence({
    agent,
    going,
    since,
    length,
    people: there.map((p) => p.name),
    topic: call.topic,
  });
  const mayCall = places.some((place) => place.agent.pubkey === call.agent);
  return { agent, going, since, length, there, sentence, mayCall };
}

function Actions({
  call,
  message,
  canOpen,
  open,
  going,
  mayCall,
}: Props & { call: CallPayload; going: boolean; mayCall: boolean }) {
  const join = callTarget(message.channelId, call.agent);
  const board = boardTarget({
    channelId: message.channelId,
    card: message.id,
  });
  const { transcript } = call;
  return (
    <div className={styles.actions}>
      {going && mayCall && canOpen(join) && (
        <Button variant="subtle" size="sm" onClick={() => open(join)}>
          Join
        </Button>
      )}
      {transcript && (
        <Button
          variant="subtle"
          size="sm"
          onClick={() =>
            open(threadLink(message.channelId, message.id, transcript))
          }
        >
          Transcript
        </Button>
      )}
      {(going || !!call.boards) && canOpen(board) && (
        <Button variant="subtle" size="sm" onClick={() => open(board)}>
          Open board
        </Button>
      )}
    </div>
  );
}

/** A call in which nobody was answered: one small line. */
function Unanswered({
  agent,
  length,
  sentence,
}: {
  agent: string;
  length: number | undefined;
  sentence: string;
}) {
  return (
    <article className={styles.unanswered} aria-label={sentence}>
      <span aria-hidden="true">
        <PhoneEndIcon size={16} />
        Call with {agent}
        {length !== undefined && ` · ${lasted(length)}`}
      </span>
    </article>
  );
}

function Card(props: Props & { call: CallPayload }) {
  const { call, message, relay } = props;
  const { agent, going, since, length, there, sentence, mayCall } = useCard(
    call,
    { message, relay },
  );
  if (isUnanswered(call))
    return <Unanswered agent={agent} length={length} sentence={sentence} />;
  return (
    <article className={styles.card} aria-label={sentence}>
      <Summary
        agent={agent}
        going={going}
        since={since}
        length={length}
        people={there}
        topic={call.topic}
      />
      <Outcome recap={call.recap} open={call.open} />
      <Actions {...props} going={going} mayCall={mayCall} />
    </article>
  );
}

export function CallCard(props: Props) {
  const call = messageCall(props.message);
  return call ? <Card {...props} call={call} /> : null;
}
