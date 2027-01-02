/** The panel with the boards of one call, which is named by its card. */
import { z } from "zod";

const named = z.object({
  channelId: z.string().regex(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
  card: z.string().regex(/^[0-9a-f]{64}$/),
});
export type BoardTarget = z.output<typeof named>;

export const boardTarget = ({ channelId, card }: BoardTarget): string =>
  `buzz://agent-call-board/${channelId}?card=${card}`;

/** The thread of the card of a call, at one of its messages. */
export const threadLink = (
  channelId: string,
  card: string,
  message: string,
): string =>
  `buzz://message?${new URLSearchParams({ channel: channelId, id: message, thread: card })}`;

export function parseBoardTarget(target: string): BoardTarget | undefined {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return undefined;
  }
  if (url.protocol !== "buzz:" || url.hostname !== "agent-call-board")
    return undefined;
  const parsed = named.safeParse({
    channelId: url.pathname.slice(1),
    card: url.searchParams.get("card"),
  });
  return parsed.success ? parsed.data : undefined;
}
