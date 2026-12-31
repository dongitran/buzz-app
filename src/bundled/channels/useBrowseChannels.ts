import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { idleJoin } from "../../features/relay/channel-join";
import type { RelaySession } from "../../features/relay/session";

const none: readonly never[] = [];
const noSubscribe = () => () => {};

/** The community's open channels, read when asked for and shown as pages land. */
export function useOpenDirectory(channels: RelaySession["channels"]) {
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<{ partial: boolean } | { error: string }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies(attempt): a retry reads again
  useEffect(() => {
    const controller = new AbortController();
    setRead(undefined);
    const options = { signal: controller.signal, descriptions: true };
    channels.readDirectory?.(options).then(
      ({ partial }) => {
        if (!controller.signal.aborted) setRead({ partial });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setRead({
            error: cause instanceof Error ? cause.message.slice(0, 240) : "",
          });
      },
    );
    return () => controller.abort();
  }, [channels, attempt]);
  const entries = useSyncExternalStore(
    channels.subscribeDirectory ?? noSubscribe,
    () => channels.browseDirectory?.() ?? none,
  );
  return {
    entries,
    loading: !read,
    error: read && "error" in read ? read.error : undefined,
    partial: !!read && "partial" in read && read.partial,
    retry: useCallback(() => setAttempt((value) => value + 1), []),
  };
}

/** One join at a time, followed until the channel lists the viewer. */
export function useBrowseJoin(
  lifecycle: RelaySession["channelLifecycle"],
  joined: ReadonlySet<string>,
  onJoined: (channelId: string) => void,
) {
  const [wanted, setWanted] = useState<{ id: string }>();
  // The lifecycle runs a join only while something is watching it.
  useEffect(() => {
    if (!lifecycle || !wanted) return;
    const release = lifecycle.watchJoin(wanted.id);
    lifecycle.join(wanted.id);
    return release;
  }, [lifecycle, wanted]);
  const state = useSyncExternalStore(
    lifecycle?.subscribe ?? noSubscribe,
    () => (wanted && lifecycle?.joinState(wanted.id)) || idleJoin,
  );
  const done = wanted && joined.has(wanted.id) ? wanted.id : undefined;
  useEffect(() => {
    if (done) onJoined(done);
  }, [done, onJoined]);
  return {
    available: !!lifecycle?.available,
    channelId: wanted?.id,
    state,
    join: useCallback((id: string) => setWanted({ id }), []),
  };
}
