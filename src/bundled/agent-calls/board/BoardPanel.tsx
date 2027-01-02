/** The boards of any call, without joining it, also days later. The card of the
 * call says which call and which agent; nobody follows along or is told. */
import { useMemo } from "react";
import { placesOf, readCall } from "../../../features/agent-calls/contracts";
import type { PanelProps } from "../../../features/panels/service";
import { useProfiles, useRelayConnection } from "../../../features/relay/react";
import type { RelayData } from "../../../features/relay/service";
import type { RelaySession } from "../../../features/relay/session";
import { Button } from "../../../shared/design-system/ui/Button";
import { formatPublicKey } from "../../../shared/identity/public-key";
import styles from "./Board.module.css";
import { BoardView } from "./BoardView";
import { type BoardTarget, parseBoardTarget } from "./target";
import { type CallThread, useCallThread } from "./useCallThread";

const nobody = () => {};

/** The card of the call is not here, or not yet. */
function NoCall({ thread }: { thread: CallThread }) {
  const status = thread.snapshot?.status;
  if (thread.refused || status === "error")
    return (
      <div className={styles.waiting}>
        <p role="alert">The board couldn’t be read.</p>
        <Button variant="subtle" onClick={thread.refresh}>
          Try again
        </Button>
      </div>
    );
  return (
    <p className={styles.waiting}>
      {status === "ready"
        ? "This call could not be found."
        : "Loading the board…"}
    </p>
  );
}

function Boards({
  session,
  origin,
  channelId,
  card,
}: BoardTarget & { session: RelaySession; origin: string | undefined }) {
  const thread = useCallThread(session, channelId, card);
  const root = thread.snapshot?.root;
  const call = useMemo(() => root && readCall(root), [root]);
  const profiles = useProfiles(session.profiles, call ? [call.agent] : []);
  if (!call) return <NoCall thread={thread} />;
  const name =
    profiles.get(call.agent)?.name ||
    placesOf(origin, channelId).find(
      (place) => place.agent.pubkey === call.agent,
    )?.agent.name ||
    formatPublicKey(call.agent) ||
    "the agent";
  return (
    <BoardView
      key={call.call}
      thread={thread}
      call={call.call}
      agent={{ pubkey: call.agent, name }}
      card={card}
      onShown={nobody}
    />
  );
}

export function BoardPanel({
  target,
  channelContext,
  relay,
}: PanelProps & { relay: RelayData }) {
  const connection = useRelayConnection(relay);
  const named = parseBoardTarget(target);
  const here =
    !channelContext ||
    (channelContext.scope === connection.scope &&
      channelContext.channelId === named?.channelId);
  return (
    <div className={styles.panel}>
      {named && here && connection.status === "ready" ? (
        <Boards
          key={`${connection.scope}:${target}`}
          session={connection.session}
          origin={connection.origin}
          {...named}
        />
      ) : (
        <p className={styles.waiting}>This board is not available here.</p>
      )}
    </div>
  );
}
