/** The thread of the card of a call, where its boards are. */
import { useCallback, useEffect, useState } from "react";
import type { RelaySession } from "../../../features/relay/session";
import type {
  ThreadSnapshot,
  ThreadView,
} from "../../../features/relay/threads";

export type CallThread = Readonly<{
  /** Absent while there is no card, and until the first answer. */
  snapshot: ThreadSnapshot | undefined;
  /** No view of this thread could be opened. */
  refused: boolean;
  /** Reads the thread again. */
  refresh(): void;
}>;

type State = Readonly<{
  view?: ThreadView;
  snapshot?: ThreadSnapshot;
  refused?: boolean;
}>;

/** A thread opens with its newest replies. The boards of a long call are further
 * back, behind the transcript, so the older pages are read as well. */
function follow(view: ThreadView, publish: (state: State) => void) {
  let asked = -1;
  const read = () => {
    const snapshot = view.snapshot();
    publish({ view, snapshot });
    const more = snapshot.status === "ready" && snapshot.canLoadMore;
    if (more && !snapshot.recovering && snapshot.replies.length !== asked) {
      asked = snapshot.replies.length;
      void view.loadMore(() => 0);
    }
  };
  const stop = view.subscribe(read);
  read();
  void view.refresh();
  return () => {
    stop();
    view.dispose();
  };
}

export function useCallThread(
  session: RelaySession,
  channelId: string,
  card: string | undefined,
): CallThread {
  const [state, setState] = useState<State>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // Each attempt opens a view of its own.
    void attempt;
    setState({});
    if (!card) return;
    let view: ThreadView;
    try {
      view = session.thread(channelId, card, { reading: true });
    } catch {
      setState({ refused: true });
      return;
    }
    return follow(view, setState);
  }, [session, channelId, card, attempt]);
  const refresh = useCallback(() => {
    if (state.view) void state.view.refresh();
    else if (state.refused) setAttempt((last) => last + 1);
  }, [state.view, state.refused]);
  return {
    snapshot: state.snapshot,
    refused: !!state.refused,
    refresh,
  };
}
