import { useMemo } from "react";
import type { CodeBlockReply } from "../conversation/contracts";
import type { ChannelMessage } from "../relay/contracts";
import { useListedChannel } from "../relay/listed-channel";
import type { RelaySession } from "../relay/session";

/** How a code block answers the message holding it: a reply in that message's
 * thread that notifies its author. Absent where the viewer can't reply. */
export function useCodeBlockReply(
  session: RelaySession | undefined,
  row: ChannelMessage,
  authorName: string,
): CodeBlockReply | undefined {
  const writable = useListedChannel(
    session?.channels,
    row.channelId,
    (channel) => !!channel && !channel.readOnly && !channel.archived,
  );
  // A send still in flight or failed isn't on the relay to be answered.
  const published =
    !row.delivery || row.delivery === "accepted" || row.delivery === "seen";
  const available = !!session?.outbox?.supports(9) && writable && published;
  const { channelId, authorId } = row;
  const rootId = row.threadRootId ?? row.id;
  return useMemo(() => {
    if (!available || !session) return undefined;
    const to = authorId === session.viewer ? undefined : authorName;
    return {
      to,
      async send(text: string): Promise<void> {
        await session.messages.reply(
          channelId,
          rootId,
          to ? `@${to} ${text}` : text,
          to ? [authorId] : [],
        );
      },
    };
  }, [available, session, channelId, rootId, authorId, authorName]);
}
