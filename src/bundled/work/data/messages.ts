import { delivered } from "../../../features/agents/relay-removal";
import type { RelaySession } from "../../../features/relay/session";
import { threadReference } from "../../../features/relay/thread-reference";
import { requestMarker } from "../model/message";
import type { Task } from "../model/types";
import { readMessages } from "./reads";

const DELIVERY_TIMEOUT_MS = 30_000;
/** Devices of one person may disagree about the time by this much. */
const CLOCK_SKEW_SECS = 5 * 60;

export type Posted =
  | Readonly<{ ok: true; id: string }>
  /** `gone`: the message it replied to was deleted. */
  | Readonly<{ ok: false; gone: boolean; reason: string }>;

export type ThreadPost =
  | Readonly<{
      ok: true;
      id: string;
      root: string;
      /** The deleted root this message takes over from. */
      replaced?: string | undefined;
    }>
  | Readonly<{ ok: false; reason: string }>;

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function confirmDelivery(
  session: RelaySession,
  id: string,
): Promise<void> {
  const { outbox } = session;
  if (!outbox) return;
  const accepted = () =>
    delivered(
      outbox,
      id,
      AbortSignal.any([
        session.lifetimeSignal,
        AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      ]),
      "The message was not sent",
    );
  try {
    await accepted();
  } catch (error) {
    const item = outbox.snapshot().find((entry) => entry.event.id === id);
    // The relay may have it: send the same event again, never a second one.
    if (item?.delivery !== "unknown") throw error;
    outbox.retry(id);
    await accepted();
  }
}

/** Sends one message and waits for the relay to take it. */
export async function post(
  session: RelaySession,
  channelId: string,
  content: string,
  mentions: readonly string[],
  target?: Readonly<{ root: string; parent: string }>,
): Promise<Posted> {
  let id: string | undefined;
  try {
    id = target
      ? session.messages.reply(
          channelId,
          target.root,
          content,
          mentions,
          [],
          target.parent,
        )
      : session.messages.send(channelId, content, mentions);
    await confirmDelivery(session, id);
    return { ok: true, id };
  } catch (error) {
    const reason = reasonOf(error);
    const gone = /reply parent not found/i.test(reason);
    // Its copy can never be sent; a failed removal only leaves it listed.
    if (gone && id) await session.outbox?.dismiss(id).catch(() => {});
    return { ok: false, gone, reason };
  }
}

/** Into the task's thread; without one, or when its root is gone, to the
 * channel, and that message starts the thread. */
export async function postToThread(
  session: RelaySession,
  channelId: string,
  content: string,
  mentions: readonly string[],
  root: string | undefined,
): Promise<ThreadPost> {
  if (root) {
    const target = { root, parent: root };
    const reply = await post(session, channelId, content, mentions, target);
    if (reply.ok) return { ok: true, id: reply.id, root };
    if (!reply.gone) return reply;
  }
  const top = await post(session, channelId, content, mentions);
  return top.ok ? { ok: true, id: top.id, root: top.id, replaced: root } : top;
}

/** `author`'s newest request for the task; `of` names one request. */
export async function findRequest(
  session: RelaySession,
  task: Task,
  author: string,
  of?: Readonly<{ seq: number; agent: string | undefined }>,
): Promise<Readonly<{ id: string; root: string }> | undefined> {
  const marker = of ? requestMarker(task.id, of.seq) : `Task ${task.id} · seq `;
  const matches = (line: string) =>
    of ? line === marker : line.startsWith(marker);
  const messages = await readMessages(session, {
    "#h": [task.channelId],
    authors: [author],
    // A request mentions its agent, which keeps a busy channel's page useful.
    ...(of?.agent ? { "#p": [of.agent] } : {}),
    since: Math.max(0, task.content.createdAt - CLOCK_SKEW_SECS),
    // Decides whether to send again: what was just sent must show.
    consistency: "strong",
  });
  const found = messages.find((message) =>
    message.content.split("\n").some(matches),
  );
  return (
    found && {
      id: found.id,
      root: threadReference(found)?.rootId ?? found.id,
    }
  );
}
