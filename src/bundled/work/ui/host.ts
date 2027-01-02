// What the entry points ask of the host: a connected controller and navigation.
import { useState } from "react";
import type { Navigation } from "../../../features/navigation/controller";
import type { PageNavigation } from "../../../features/navigation/service";
import { useRelayConnection } from "../../../features/relay/react";
import type { RelayData, RelaySnapshot } from "../../../features/relay/service";
import { supportsWork, workController } from "../data/create";
import {
  WORK_PAGE_ID,
  WORK_PLUGIN_ID,
  type WorkLink,
  workRoute,
} from "../model/link";

export type Hosted = Readonly<{ relay: RelayData; navigator: Navigation }>;

/** The controller, once the community is connected and can keep tasks. */
export function useWork(relay: RelayData) {
  const connection = useRelayConnection(relay);
  const session =
    connection.status === "ready" ? connection.session : undefined;
  const controller =
    session && supportsWork(session) ? workController(session) : undefined;
  return { connection, session, controller };
}

const scopeOf = ({ viewer, origin }: RelaySnapshot) =>
  viewer && origin ? { viewer, communityOrigin: origin } : undefined;

export function openThread(
  { relay, navigator }: Hosted,
  channelId: string,
  root: string,
) {
  const scope = scopeOf(relay.snapshot());
  if (!scope) return;
  void navigator.open({
    version: 1,
    kind: "conversation",
    scope,
    channelId,
    messageId: root,
    threadRootId: root,
  });
}

export function openWork(
  { relay, navigator }: Hosted,
  { channelId, taskId }: WorkLink,
) {
  const scope = scopeOf(relay.snapshot());
  void navigator.open({
    version: 1,
    kind: "page",
    pluginId: WORK_PLUGIN_ID,
    pageId: WORK_PAGE_ID,
    ...(scope && { scope }),
    route: {
      version: 1,
      params: {
        ...(channelId && { channel: channelId }),
        ...(taskId && { task: taskId }),
      },
    },
  });
}

/** The page's address, kept while the host rebinds between visits. */
export function useRoute(navigation: PageNavigation | undefined): WorkLink {
  const target = navigation?.target;
  const next =
    target?.kind === "page"
      ? (workRoute(target.route?.params) ?? {})
      : undefined;
  const [held, setHeld] = useState<WorkLink>(next ?? {});
  if (
    next &&
    (next.channelId !== held.channelId || next.taskId !== held.taskId)
  )
    setHeld(next);
  return held;
}
