import type {
  ChannelMessage,
  ChannelSummary,
} from "../../../features/relay/contracts";
import type { RelaySession } from "../../../features/relay/session";
import { supportsWork } from "../data/create";

/** Whether a channel shows a Tasks tab: a stream channel that is not a huddle,
 * guests included. */
export function hasTaskTab(
  channel: ChannelSummary,
  session: RelaySession,
): boolean {
  return (
    supportsWork(session) &&
    channel.channelType === "stream" &&
    !channel.huddle &&
    !channel.archived
  );
}

/** Whether the viewer can make a task from this message. */
export function canCreateFrom(
  message: ChannelMessage,
  session: RelaySession,
): boolean {
  // An unsent message has no id the relay knows yet.
  if (message.delivery === "sending" || message.delivery === "failed")
    return false;
  const channel = session.channels
    .list()
    .channels.find((item) => item.id === message.channelId);
  return (
    !!channel &&
    hasTaskTab(channel, session) &&
    !channel.readOnly &&
    channel.viewerRole !== "guest"
  );
}
