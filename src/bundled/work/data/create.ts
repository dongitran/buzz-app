import type { RelaySession } from "../../../features/relay/session";
import { otherWriter } from "../model/merge";
import { toRevision } from "../model/parse";
import type { ActionResult, Revision, Task, TaskRead } from "../model/types";
import type { BoardState, WorkController } from "./controller";
import { taskOf } from "./effects";
import { assignees } from "./people";
import { findByRoot, readRevisions } from "./reads";
import { WorkActions } from "./run";
import { WorkStore } from "./store";

const controllers = new WeakMap<RelaySession, WorkController>();

/** Whether this community's relay can hold tasks. */
export function supportsWork(session: RelaySession): boolean {
  return (
    session.artifactSync === true &&
    !!session.configArtifactWriter &&
    !!session.snapshotRead
  );
}

const UNSUPPORTED: ActionResult = {
  ok: false,
  reason: "unsupported",
  message: "This community's relay can't hold tasks.",
};
const NO_BOARD: BoardState = {
  status: "unsupported",
  channels: [],
  tasks: [],
  closedOmitted: false,
  activity: new Map(),
};
const NO_TASK: TaskRead = { state: "missing" };

function unsupported(): WorkController {
  const refuse = () => Promise.resolve(UNSUPPORTED);
  const idle = () => () => {};
  // One handle, so a subscribing surface does not resubscribe on every render.
  const watch = { snapshot: () => NO_TASK, subscribe: idle, retry: () => {} };
  const thread = { snapshot: () => undefined, subscribe: idle };
  return {
    snapshot: () => NO_BOARD,
    subscribe: idle,
    retry: () => {},
    watch: () => watch,
    threadTask: () => thread,
    history: () => Promise.resolve([]),
    findByRoot: () => Promise.resolve(NO_TASK),
    assignees: () => Promise.resolve([]),
    textEditedByOther: () => Promise.resolve(undefined),
    create: refuse,
    run: refuse,
    restore: refuse,
  };
}

async function textEditedByOther(
  session: RelaySession,
  task: Task,
): Promise<string | undefined> {
  const revisions = await readRevisions(session, task.channelId, task.id);
  const live = revisions.flatMap((event) => taskOf(event) ?? []);
  return otherWriter(live, session.viewer ?? "");
}

function build(session: RelaySession): WorkController {
  const store = new WorkStore(session);
  const actions = new WorkActions(session, store.note);
  return {
    snapshot: store.snapshot,
    subscribe: store.subscribe,
    retry: store.retry,
    watch: store.watch,
    threadTask: store.threadTask,
    async history(channelId, id): Promise<readonly Revision[]> {
      const revisions = await readRevisions(session, channelId, id);
      return revisions.flatMap((event) => toRevision(event) ?? []);
    },
    findByRoot: (channelId, rootId) => findByRoot(session, channelId, rootId),
    assignees: (channelId) => assignees(session, channelId),
    textEditedByOther: (task) => textEditedByOther(session, task),
    create: actions.create,
    async run(base, action): Promise<ActionResult> {
      const result = await actions.run(base, action);
      // A reply writes no revision, yet changes what the thread says.
      if (result.ok && action.kind === "reply") store.reread();
      return result;
    },
    restore: actions.restore,
  };
}

/** The one controller of a relay session. */
export function workController(session: RelaySession): WorkController {
  let controller = controllers.get(session);
  if (!controller) {
    controller = supportsWork(session) ? build(session) : unsupported();
    controllers.set(session, controller);
  }
  return controller;
}
