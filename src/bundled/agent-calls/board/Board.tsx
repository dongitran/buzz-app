/** The board of a call that is going on. */
import type { BoardProps } from "../../../features/agent-calls/contracts";
import { BoardView } from "./BoardView";
import { useCallThread } from "./useCallThread";

export default function Board(props: BoardProps) {
  const thread = useCallThread(props.session, props.channelId, props.card);
  // Another call is another board: nothing of the last one is held.
  return <BoardView key={props.call} {...props} thread={thread} fit />;
}
