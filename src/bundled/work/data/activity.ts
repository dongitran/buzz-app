import type { EventData } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import { NOT_PICKED_UP_SECS, type TaskActivity } from "../model/attention";
import type { Task } from "../model/types";
import { namesOf } from "./people";
import { readMessages } from "./reads";

const TICK_MS = 60_000;
const ROOTS_PER_READ = 100;

const now = () => Math.floor(Date.now() / 1000);

/** Tasks whose thread decides what their card says. */
function needsLook(task: Task, at: number): boolean {
  const { assignee, status, blockedBy, dispatch } = task.content;
  if (!assignee?.agent || !task.root || !dispatch) return false;
  if (status === "blocked") return blockedBy === "agent";
  return status === "todo" && at - dispatch.at > NOT_PICKED_UP_SECS;
}

const tagged = (message: EventData, name: string, value: string) =>
  message.tags.some((tag) => tag[0] === name && tag[1] === value);

/**
 * When the agent wrote after a person answered its question: a mention since
 * the task became blocked, so the question itself never counts.
 */
function followedUpAt(
  task: Task,
  agent: string,
  people: readonly EventData[],
  replies: readonly number[],
): number | undefined {
  const { status, updatedAt } = task.content;
  if (status !== "blocked") return undefined;
  // Infinity without an answer, which no message comes after.
  const answeredAt = Math.min(
    ...people
      .filter((message) => message.created_at >= updatedAt)
      .filter((message) => tagged(message, "p", agent))
      .map((message) => message.created_at),
  );
  const later = replies.filter((at) => at > answeredAt);
  return later.length ? Math.max(...later) : undefined;
}

/** What the thread shows about the agent since its request. */
function threadActivity(
  task: Task,
  messages: readonly EventData[],
  isAgent: (pubkey: string) => boolean,
): TaskActivity {
  const { assignee, dispatch } = task.content;
  const { root } = task;
  if (!assignee || !dispatch || !root) return {};
  const agent = assignee.pubkey;
  const thread = messages.filter(
    (message) =>
      message.created_at >= dispatch.at && tagged(message, "e", root),
  );
  const replies = thread
    .filter((message) => message.pubkey === agent)
    .map((message) => message.created_at);
  const people = thread.filter(
    (message) => message.pubkey !== agent && !isAgent(message.pubkey),
  );
  const asked = Math.max(dispatch.at, ...replies);
  const after = people.filter((message) => message.created_at > asked);
  // One mention is enough: the agent has the answer.
  const unanswered =
    after.length > 0 && !after.some((message) => tagged(message, "p", agent));
  const followedUp = followedUpAt(task, agent, people, replies);
  return {
    ...(asked > dispatch.at ? { agentRepliedAt: asked } : {}),
    ...(unanswered
      ? { unansweredAt: Math.max(...after.map((item) => item.created_at)) }
      : {}),
    ...(followedUp === undefined ? {} : { followedUpAt: followedUp }),
  };
}

/** `strong` reads the relay's writer, which has what was just sent. */
async function readActivity(
  session: RelaySession,
  tasks: readonly Task[],
  strong: boolean,
): Promise<ReadonlyMap<string, TaskActivity>> {
  const roots = tasks.flatMap((task) => task.root ?? []);
  const channels = [...new Set(tasks.map((task) => task.channelId))];
  const since = Math.min(
    ...tasks.map((task) => task.content.dispatch?.at ?? now()),
  );
  const pages: Promise<readonly EventData[]>[] = [];
  for (let start = 0; start < roots.length; start += ROOTS_PER_READ) {
    const part = roots.slice(start, start + ROOTS_PER_READ);
    const filter = { "#h": channels, "#e": part, since };
    pages.push(
      readMessages(
        session,
        strong ? { ...filter, consistency: "strong" } : filter,
      ),
    );
  }
  const messages = (await Promise.all(pages)).flat();
  await namesOf(
    session,
    messages.map((message) => message.pubkey),
  );
  const profiles = session.profiles.snapshot();
  const isAgent = (pubkey: string) => !!profiles.get(pubkey)?.isAgent;
  return new Map(
    tasks.map((task) => [task.id, threadActivity(task, messages, isAgent)]),
  );
}

const describe = (activity: ReadonlyMap<string, TaskActivity>) =>
  JSON.stringify([...activity].sort(([a], [b]) => a.localeCompare(b)));

/** What the activity of a task is computed from, besides its messages. */
const signature = (tasks: readonly Task[]) =>
  tasks
    .map(({ id, root, content }) => {
      const { status, dispatch, updatedAt } = content;
      return `${id} ${root} ${status} ${dispatch?.at} ${updatedAt}`;
    })
    .sort()
    .join("\n");

/** Reads the threads of the tasks that need it, on change and every minute. */
export function activityReader(
  session: RelaySession,
  tasks: () => readonly Task[],
  changed: () => void,
) {
  let activity: ReadonlyMap<string, TaskActivity> = new Map();
  let timer: ReturnType<typeof setInterval> | undefined;
  let watched = "";
  let generation = 0;

  const wanted = () => tasks().filter((task) => needsLook(task, now()));

  async function refresh(strong: boolean): Promise<void> {
    const started = ++generation;
    const looked = wanted();
    watched = signature(looked);
    const next = looked.length
      ? await readActivity(session, looked, strong)
      : new Map<string, TaskActivity>();
    // A newer read, or the end of the board, owns the result now.
    if (started !== generation || describe(next) === describe(activity)) return;
    activity = next;
    changed();
  }

  // A failed read keeps what was known; the next tick reads again.
  const update = (strong = false) => void refresh(strong).catch(() => {});

  return {
    snapshot: () => activity,
    start() {
      timer ??= setInterval(() => update(), TICK_MS);
    },
    /** Reads again when the set of tasks that need a look changed. */
    track() {
      if (signature(wanted()) !== watched) update();
    },
    /** Reads again at once, after a message of ours went out. */
    reread: () => update(true),
    stop() {
      generation++;
      clearInterval(timer);
      timer = undefined;
      activity = new Map();
      watched = "";
    },
  };
}
