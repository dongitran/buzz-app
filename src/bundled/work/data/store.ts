import type { RelaySession } from "../../../features/relay/session";
import type { Task, TaskRead } from "../model/types";
import { activityReader } from "./activity";
import { BoardViews } from "./board";
import type {
  BoardState,
  TaskWatch,
  ThreadTask,
  WatchedRead,
} from "./controller";
import { readHead, taskRead } from "./reads";

type Watched = {
  readonly channelId: string;
  readonly id: string;
  readonly listeners: Set<() => void>;
  read: WatchedRead | undefined;
  /** Held by a view when last looked: leaving one means reading it again. */
  inView: boolean;
  fetching: boolean;
  again: boolean;
};

/** The view of one channel, kept while a chat shows its tasks' chips. */
type Chat = Readonly<{ views: BoardViews; listeners: Set<() => void> }>;

const EMPTY: BoardState = {
  status: "loading",
  channels: [],
  tasks: [],
  closedOmitted: false,
  activity: new Map(),
};
const FAILED: WatchedRead = { state: "failed" };

const keyOf = (channelId: string, id: string) => `${channelId}/${id}`;

const version = (read: WatchedRead | undefined) => {
  if (!read) return "";
  if (read.state === "live") return read.task.eventId;
  return read.state === "deleted" ? read.eventId : read.state;
};

const sameBoard = (a: BoardState, b: BoardState) =>
  a.status === b.status &&
  a.error === b.error &&
  a.closedOmitted === b.closedOmitted &&
  a.activity === b.activity &&
  // The views keep this list until a channel or its members change.
  a.channels === b.channels &&
  a.tasks.length === b.tasks.length &&
  a.tasks.every((task, index) => task === b.tasks[index]);

/**
 * The board, thread chips and single-task watches, reading only while someone
 * listens. Only the board covers every channel and reads threads.
 */
export class WorkStore {
  private readonly session: RelaySession;
  private readonly listeners = new Set<() => void>();
  private readonly chats = new Map<string, Chat>();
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
    session.lifetimeSignal.addEventListener("abort", () => this.end(), {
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

  readonly retry = (): void => {
    if (!this.running) return;
    this.session.channels.refreshList?.();
    this.board.stop();
    this.board.start();
  };

  /** One handle per task, so subscribing to it stays stable across renders. */
  readonly watch = (channelId: string, id: string): TaskWatch => {
    const key = keyOf(channelId, id);
    const known = this.handles.get(key);
    if (known) return known;
    const handle: TaskWatch = {
      snapshot: () => this.peek(channelId, id),
      subscribe: (listener) => this.subscribeWatch(channelId, id, listener),
      retry: () => this.retryWatch(key),
    };
    this.handles.set(key, handle);
    return handle;
  };

  readonly threadTask = (channelId: string, rootId: string): ThreadTask => ({
    snapshot: () =>
      this.inViews(channelId, (views) => views.findByThread(channelId, rootId)),
    subscribe: (listener) => this.subscribeChat(channelId, listener),
  });

  /** Reads the threads again at once, after a reply went out. */
  readonly reread = (): void => {
    if (this.running) this.activity.reread();
  };

  /** A head just written, for a watched task that no view holds. */
  readonly note = (read: TaskRead, channelId: string, id: string): void => {
    const entry = this.watched.get(keyOf(channelId, id));
    if (entry && !this.find(channelId, id)) this.publish(entry, read);
  };

  /** What an open view of the channel holds: the board's, else the chat's. */
  private inViews<T>(
    channelId: string,
    pick: (views: BoardViews) => T | undefined,
  ): T | undefined {
    const chat = this.chats.get(channelId)?.views;
    const held = this.running ? pick(this.board) : undefined;
    return held ?? (chat && pick(chat));
  }

  private find(channelId: string, id: string): Task | undefined {
    return this.inViews(channelId, (views) => views.find(channelId, id));
  }

  /** Whether an open view may still bring the channel's tasks. */
  private pending(channelId: string): boolean {
    return (
      (this.running && this.board.pending(channelId)) ||
      !!this.chats.get(channelId)?.views.pending(channelId)
    );
  }

  private peek(channelId: string, id: string): WatchedRead | undefined {
    const entry = this.watched.get(keyOf(channelId, id));
    if (entry) return entry.read;
    const task = this.find(channelId, id);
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

  private publish(entry: Watched, read: WatchedRead | undefined) {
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
        if (current() && !this.find(channelId, id))
          this.publish(entry, taskRead(head));
      })
      // What it shows stays; with nothing to show, it says it couldn't load.
      .catch(() => {
        if (current() && !entry.read) this.publish(entry, FAILED);
      })
      .finally(() => {
        const again = entry.again && current();
        entry.fetching = false;
        entry.again = false;
        if (again) this.fetch(entry);
      });
  }

  private update(entry: Watched) {
    const task = this.find(entry.channelId, entry.id);
    if (task) {
      entry.inView = true;
      this.publish(entry, this.liveRead(task));
      return;
    }
    const left = entry.inView;
    entry.inView = false;
    const unread =
      (!entry.read || entry.read === FAILED) && !this.pending(entry.channelId);
    if (left || unread) this.fetch(entry);
  }

  private retryWatch(key: string) {
    const entry = this.watched.get(key);
    if (entry?.read !== FAILED) return;
    this.publish(entry, undefined);
    this.fetch(entry);
  }

  private refresh() {
    if (this.running) this.publishBoard();
    for (const chat of this.chats.values())
      for (const listener of chat.listeners) listener();
    for (const entry of this.watched.values()) this.update(entry);
  }

  private publishBoard() {
    const next = { ...this.board.read(), activity: this.activity.snapshot() };
    if (!sameBoard(this.state, next)) {
      this.state = next;
      for (const listener of this.listeners) listener();
    }
    this.activity.track();
  }

  private start() {
    if (this.running || this.session.lifetimeSignal.aborted) return;
    this.running = true;
    this.activity.start();
    this.board.start();
  }

  private stopBoard() {
    if (!this.running) return;
    this.running = false;
    this.board.stop();
    this.activity.stop();
    this.state = EMPTY;
  }

  private end() {
    this.stopBoard();
    for (const chat of this.chats.values()) chat.views.stop();
    this.chats.clear();
    this.watched.clear();
  }

  /** Ends the reads once nobody listens; a resubscribe at once keeps them. */
  private release() {
    queueMicrotask(() => {
      for (const [key, entry] of this.watched)
        if (!entry.listeners.size) this.watched.delete(key);
      for (const [channelId, chat] of this.chats) {
        if (chat.listeners.size) continue;
        chat.views.stop();
        this.chats.delete(channelId);
      }
      if (!this.listeners.size) this.stopBoard();
    });
  }

  private chat(channelId: string): Chat {
    const known = this.chats.get(channelId);
    if (known) return known;
    const views = new BoardViews(this.session, () => this.refresh(), channelId);
    const chat: Chat = { views, listeners: new Set() };
    this.chats.set(channelId, chat);
    views.start();
    return chat;
  }

  private subscribeChat(channelId: string, listener: () => void): () => void {
    if (this.session.lifetimeSignal.aborted) return () => {};
    const chat = this.chat(channelId);
    chat.listeners.add(listener);
    return () => {
      chat.listeners.delete(listener);
      this.release();
    };
  }

  private subscribeWatch(
    channelId: string,
    id: string,
    listener: () => void,
  ): () => void {
    if (this.session.lifetimeSignal.aborted) return () => {};
    const entry = this.entry(channelId, id);
    entry.listeners.add(listener);
    // A panel subscribes the board in the same commit, which then serves it.
    queueMicrotask(() => {
      if (this.watched.get(keyOf(channelId, id)) === entry) this.update(entry);
    });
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
