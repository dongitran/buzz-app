import type { EventData, ReadFilter } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import { derivedTaskId } from "../model/ids";
import { parseRevision, type ParsedRevision, TASK_KIND } from "../model/parse";
import { type Task, type TaskRead, TASK_TYPE } from "../model/types";

/** Far more revisions than a task gets. */
const HISTORY_LIMIT = 500;
const MESSAGE_LIMIT = 200;

async function read(
  session: RelaySession,
  filter: ReadFilter,
): Promise<readonly EventData[]> {
  if (!session.snapshotRead) throw new Error("This community can't hold tasks");
  return session.snapshotRead([filter], { signal: session.lifetimeSignal });
}

function isOf(event: EventData, channelId: string, id: string): boolean {
  const parsed = parseRevision(event);
  if (!parsed) return false;
  const task = parsed.kind === "live" ? parsed.task : parsed;
  return task.id === id && task.channelId === channelId;
}

/** `strong` reads from the relay's writer, for what a write is decided or
 * confirmed by. */
type Freshness = Readonly<{ strong?: boolean; limit?: number }>;

const consistency = (strong: boolean | undefined) =>
  strong ? ({ consistency: "strong" } as const) : {};

/** The revisions of one task, newest first; the first is its head. */
export async function readRevisions(
  session: RelaySession,
  channelId: string,
  id: string,
  { strong, limit = HISTORY_LIMIT }: Freshness = {},
): Promise<readonly EventData[]> {
  const events = await read(session, {
    kinds: [TASK_KIND],
    artifact: "history",
    "#h": [channelId],
    "#d": [id],
    limit,
    ...consistency(strong),
  });
  return events.filter((event) => isOf(event, channelId, id));
}

export async function readHead(
  session: RelaySession,
  channelId: string,
  id: string,
  { strong }: Pick<Freshness, "strong"> = {},
): Promise<ParsedRevision | undefined> {
  const [head] = await readRevisions(session, channelId, id, {
    limit: 1,
    ...(strong ? { strong } : {}),
  });
  return head && parseRevision(head);
}

export function taskRead(head: ParsedRevision | undefined): TaskRead {
  if (!head) return { state: "missing" };
  if (head.kind === "live") return { state: "live", task: head.task };
  const { id, channelId, eventId, by, at } = head;
  return { state: "deleted", id, channelId, eventId, by, at };
}

/** The task of a thread: the derived id first (also when deleted), then the
 * task whose `root` is the thread, which a task made elsewhere has. */
export async function findByRoot(
  session: RelaySession,
  channelId: string,
  rootId: string,
): Promise<TaskRead> {
  const derived = derivedTaskId(channelId, rootId);
  const head = await readHead(session, channelId, derived);
  if (head) return taskRead(head);
  const task = await readByRoot(session, channelId, rootId);
  return task ? { state: "live", task } : { state: "missing" };
}

/** A live task whose thread is `rootId`, found by the current view. */
async function readByRoot(
  session: RelaySession,
  channelId: string,
  rootId: string,
): Promise<Task | undefined> {
  const events = await read(session, {
    kinds: [TASK_KIND],
    artifact: "current",
    "#h": [channelId],
    "#type": [TASK_TYPE],
    "#root": [rootId],
    limit: 1,
  });
  for (const event of events) {
    const parsed = parseRevision(event);
    if (parsed?.kind === "live" && parsed.task.root === rootId)
      return parsed.task;
  }
  return undefined;
}

type MessageFilter = Readonly<{
  "#h": readonly string[];
  "#e"?: readonly string[];
  "#p"?: readonly string[];
  authors?: readonly string[];
  since: number;
  consistency?: "strong";
}>;

/** Newest messages first, as the relay serves them. */
export async function readMessages(
  session: RelaySession,
  filter: MessageFilter,
): Promise<readonly EventData[]> {
  const events = await read(session, {
    ...filter,
    kinds: [9],
    limit: MESSAGE_LIMIT,
  });
  return events.filter((event) => event.kind === 9);
}
