import type { RelaySession } from "../../../features/relay/session";
import type { Task, TaskRead } from "../model/types";
import { activityReader } from "./activity";
import { BoardViews } from "./board";
import type { BoardState, TaskWatch } from "./controller";
import { readHead, taskRead } from "./reads";

type Watched = {
  readonly channelId: string;
  readonly id: string;
  readonly listeners: Set<() => void>;
  read: TaskRead | undefined;
  /** Held by a view when last looked: leaving one means reading it again. */
  inView: boolean;
  fetching: boolean;
  again: boolean;
};

const EMPTY: BoardState = {
  status: "loading",
  channels: [],
  tasks: [],
  closedOmitted: false,
  activity: new Map(),
};

const keyOf = (channelId: string, id: string) => `${channelId}/${id}`;

const version = (read: TaskRead | undefined) => {
  if (!read) return "";
  if (read.state === "live") return read.task.eventId;
  return read.state === "deleted" ? read.eventId : "missing";
};

const sameList = <T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T | undefined) => boolean,
) => a.length === b.length && a.every((item, index) => same(item, b[index]));

const sameBoard = (a: BoardState, b: BoardState) =>
  a.status === b.status &&
  a.error === b.error &&
  a.closedOmitted === b.closedOmitted &&
  a.activity === b.activity &&
  sameList(a.tasks, b.tasks, (x, y) => x === y) &&
  sameList(
    a.channels,
    b.channels,
    (x, y) => x.id === y?.id && x.name === y.name && x.writable === y.writable,
  );

/** The board and single-task watches, reading only while someone listens. */
export class WorkStore {
  private readonly session: RelaySession;
  private readonly listeners = new Set<() => void>();
  private readonly watched = new Map<string, Watched>();
  private readonly handles = new Map<string, TaskWatch>();
  private readonly reads = new WeakMap<Task, TaskRead>();
  private readonly board: BoardViews;
  private readonly activity: ReturnType<typeof activityReader>;
  private state = EMPTY;
  private running = false;

  constructor(session: RelaySession) {
    this.session = session;
    this.board = new BoardViews(session, () => this.refresh());
    this.activity = activityReader(
      session,
      () => this.state.tasks,
      () => this.refresh(),
    );
    session.lifetimeSignal.addEventListener("abort", () => this.stop(), {
      once: true,
    });
  }

  readonly snapshot = (): BoardState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => {
      this.listeners.delete(listener);
      this.release();
    };
  };

  /** One handle per task, so subscribing to it stays stable across renders. */
  readonly watch = (channelId: string, id: string): TaskWatch => {
    const key = keyOf(channelId, id);
    const known = this.handles.get(key);
    if (known) return known;
    const handle: TaskWatch = {
      snapshot: () => this.peek(channelId, id),
      subscribe: (listener) => this.subscribeWatch(channelId, id, listener),
    };
    this.handles.set(key, handle);
    return handle;
  };

  /** A head just written, for a watched task that no view holds. */
  readonly note = (read: TaskRead, channelId: string, id: string): void => {
    const entry = this.watched.get(keyOf(channelId, id));
    if (entry && !this.board.find(channelId, id)) this.publish(entry, read);
  };

  private peek(channelId: string, id: string): TaskRead | undefined {
    const entry = this.watched.get(keyOf(channelId, id));
    if (entry) return entry.read;
    const task = this.board.find(channelId, id);
    return task && this.liveRead(task);
  }

  /** One object per task, so a watch's snapshot is stable. */
  private liveRead(task: Task): TaskRead {
    const known = this.reads.get(task);
    if (known) return known;
    const read: TaskRead = { state: "live", task };
    this.reads.set(task, read);
    return read;
  }

  private publish(entry: Watched, read: TaskRead) {
    if (version(entry.read) === version(read)) return;
    entry.read = read;
    for (const listener of entry.listeners) listener();
  }

  /** One history read for a task that no view holds. */
  private fetch(entry: Watched) {
    if (entry.fetching) {
      entry.again = true;
      return;
    }
    entry.fetching = true;
    const { channelId, id } = entry;
    // False once nobody watches it: nothing more is read then.
    const current = () => this.watched.get(keyOf(channelId, id)) === entry;
    void readHead(this.session, channelId, id)
      .then((head) => {
        if (current() && !this.board.find(channelId, id))
          this.publish(entry, taskRead(head));
      })
      // What it showed stays; the next change of the board reads again.
      .catch(() => {})
      .finally(() => {
        const again = entry.again && current();
        entry.fetching = false;
        entry.again = false;
        if (again) this.fetch(entry);
      });
  }

  private update(entry: Watched) {
    const task = this.board.find(entry.channelId, entry.id);
    if (task) {
      entry.inView = true;
      this.publish(entry, this.liveRead(task));
      return;
    }
    const left = entry.inView;
    entry.inView = false;
    const unread = !entry.read && !this.board.pending(entry.channelId);
    if (left || unread) this.fetch(entry);
  }

  private refresh() {
    if (!this.running) return;
    const next = { ...this.board.read(), activity: this.activity.snapshot() };
    if (!sameBoard(this.state, next)) {
      this.state = next;
      for (const listener of this.listeners) listener();
    }
    this.activity.track();
    for (const entry of this.watched.values()) this.update(entry);
  }

  private start() {
    if (this.running || this.session.lifetimeSignal.aborted) return;
    this.running = true;
    this.activity.start();
    this.board.start();
  }

  private stop() {
    if (!this.running) return;
    this.running = false;
    this.board.stop();
    this.activity.stop();
    this.watched.clear();
    this.state = EMPTY;
  }

  /** Ends the reads once nobody listens; a resubscribe at once keeps them. */
  private release() {
    queueMicrotask(() => {
      for (const [key, entry] of this.watched)
        if (!entry.listeners.size) this.watched.delete(key);
      if (!this.listeners.size && !this.watched.size) this.stop();
    });
  }

  private subscribeWatch(
    channelId: string,
    id: string,
    listener: () => void,
  ): () => void {
    const entry = this.entry(channelId, id);
    entry.listeners.add(listener);
    if (this.running) this.update(entry);
    else this.start();
    return () => {
      entry.listeners.delete(listener);
      this.release();
    };
  }

  private entry(channelId: string, id: string): Watched {
    const key = keyOf(channelId, id);
    const known = this.watched.get(key);
    if (known) return known;
    const entry: Watched = {
      channelId,
      id,
      listeners: new Set(),
      read: undefined,
      inView: false,
      fetching: false,
      again: false,
    };
    this.watched.set(key, entry);
    return entry;
  }
}
