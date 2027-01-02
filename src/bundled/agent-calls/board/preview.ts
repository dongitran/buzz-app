/** One line about a call for lists and notifications. The host gives such a line
 * no message data, so it goes by what the card has read already, and leaves the
 * text of the message as it is otherwise. */
import type { CallPayload } from "../../../features/agent-calls/contracts";
import type { MessagePreviewPresentation } from "../../../features/conversation/contracts";
import type { ChannelMessage } from "../../../features/relay/contracts";
import type { RelayData } from "../../../features/relay/service";
import { formatItemTimestamp } from "../../../shared/datetime";
import { cardSentence, cardState } from "./call";

/** Cards that a line can still be written for: the newest that were read. */
const KEPT = 200;

export function cardPreviews(relay: RelayData) {
  const cards = new Map<string, { content: string; call: CallPayload }>();
  const listeners = new Set<() => void>();
  function text(
    source: Parameters<MessagePreviewPresentation["text"]>[0],
  ): string | undefined {
    const card = cards.get(source.messageId);
    // Another text is an edit that no card has read yet.
    if (!card || card.content !== source.content) return undefined;
    const connection = relay.snapshot();
    if (connection.scope !== source.scope) return undefined;
    const profiles = connection.session.profiles.snapshot();
    const { call } = card;
    const { going, length, people } = cardState(
      call,
      Math.floor(Date.now() / 1000),
    );
    const names = [call.agent, ...people].map((p) => profiles.get(p)?.name);
    if (!names.every((name): name is string => !!name)) return undefined;
    const [agent = "", ...there] = names;
    const since = formatItemTimestamp(call.started, { withTime: true });
    const { topic } = call;
    return cardSentence({
      agent,
      going,
      since,
      length,
      people: there,
      topic,
    });
  }
  return {
    /** Keeps what a card says, for the lines about it. */
    read(message: ChannelMessage, call: CallPayload) {
      const known = cards.get(message.id);
      if (known?.content === message.content && known.call === call) return;
      cards.delete(message.id);
      cards.set(message.id, { content: message.content, call });
      const [oldest] = cards.keys();
      if (cards.size > KEPT && oldest) cards.delete(oldest);
      // A card is read while the app draws, which must not be interrupted.
      queueMicrotask(() => {
        for (const listener of listeners) listener();
      });
    },
    preview: {
      text,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    } satisfies MessagePreviewPresentation,
  };
}
