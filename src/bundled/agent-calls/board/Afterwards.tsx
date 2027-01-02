/** What came out of a call, in its window: the way to the transcript and the
 * boards, and the last board. */
import { readCall } from "../../../features/agent-calls/contracts";
import type { RelaySession } from "../../../features/relay/session";
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Board.module.css";
import { BoardView } from "./BoardView";
import { boardsOf } from "./boards";
import { boardTarget, threadLink } from "./target";
import { useCallThread } from "./useCallThread";

const nobody = () => {};

type Props = Readonly<{
  session: RelaySession;
  channelId: string;
  call: string;
  agent: Readonly<{ pubkey: string; name: string }>;
  /** The message that stands for the call. */
  card: string;
  open(target: string): void;
}>;

export default function Afterwards({
  session,
  channelId,
  call,
  agent,
  card,
  open,
}: Props) {
  const thread = useCallThread(session, channelId, card);
  const root = thread.snapshot?.root;
  const said = root && readCall(root);
  const replies = thread.snapshot?.replies ?? [];
  const drawn = said?.boards ?? boardsOf(replies, call, agent.pubkey).length;
  const transcript = said?.transcript;
  return (
    <>
      {(transcript || drawn > 0) && (
        <div className={styles.after}>
          {transcript && (
            <Button
              variant="subtle"
              size="sm"
              onClick={() => open(threadLink(channelId, card, transcript))}
            >
              Transcript
            </Button>
          )}
          {drawn > 0 && (
            <Button
              variant="subtle"
              size="sm"
              onClick={() => open(boardTarget({ channelId, card }))}
            >
              Open board
            </Button>
          )}
        </div>
      )}
      {drawn > 0 && (
        <BoardView
          session={session}
          channelId={channelId}
          call={call}
          agent={agent}
          card={card}
          thread={thread}
          onShown={nobody}
          fit
        />
      )}
    </>
  );
}
