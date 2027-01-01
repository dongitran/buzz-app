import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  Assignable,
  BoardState,
  WatchedRead,
  WorkController,
} from "../data/controller";
import type { TaskActivity } from "../model/attention";
import type { Revision, Task } from "../model/types";

export function useBoard(controller: WorkController): BoardState {
  // Stable functions: a new one would end and reopen the board's views.
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller],
  );
  const snapshot = useCallback(() => controller.snapshot(), [controller]);
  return useSyncExternalStore(subscribe, snapshot);
}

export function useTaskRead(
  controller: WorkController,
  channelId: string,
  id: string,
): Readonly<{ read: WatchedRead | undefined; retry(): void }> {
  const watch = useMemo(
    () => controller.watch(channelId, id),
    [controller, channelId, id],
  );
  const subscribe = useCallback(
    (listener: () => void) => watch.subscribe(listener),
    [watch],
  );
  const snapshot = useCallback(() => watch.snapshot(), [watch]);
  const read = useSyncExternalStore(subscribe, snapshot);
  return { read, retry: watch.retry };
}

/** The task of a thread, from a view of its channel alone. */
export function useThreadTask(
  controller: WorkController,
  channelId: string,
  rootId: string,
): Task | undefined {
  const thread = useMemo(
    () => controller.threadTask(channelId, rootId),
    [controller, channelId, rootId],
  );
  const subscribe = useCallback(
    (listener: () => void) => thread.subscribe(listener),
    [thread],
  );
  const snapshot = useCallback(() => thread.snapshot(), [thread]);
  return useSyncExternalStore(subscribe, snapshot);
}

/** Moves focus into a task as it opens, and back to its card as it closes. */
export function useTaskFocus(taskId: string | undefined) {
  const panel = useRef<HTMLElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const shown = useRef<string>(undefined);
  useEffect(() => {
    const closed = shown.current;
    shown.current = taskId;
    // A New task dialog closing in the same change gives the focus back to its
    // button, in a microtask queued before this one.
    queueMicrotask(() => {
      if (taskId) panel.current?.focus();
      // A panel that had the focus left it on the body; anywhere else is a
      // place the person chose.
      else if (closed && document.activeElement === document.body)
        cardOf(board.current, closed)?.focus();
    });
  }, [taskId]);
  return { panel, board };
}

/** The card of a task on a board, else the board itself. */
function cardOf(board: HTMLDivElement | null, taskId: string) {
  const cards = board?.querySelectorAll<HTMLElement>("[data-task-id]") ?? [];
  return [...cards].find((card) => card.dataset.taskId === taskId) ?? board;
}

const TICK_MS = 30_000;
const seconds = () => Math.floor(Date.now() / 1000);

/** Unix seconds, renewed so time-based warnings appear without new data. */
export function useNow(): number {
  const [now, setNow] = useState(seconds);
  useEffect(() => {
    const timer = setInterval(() => setNow(seconds()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function useAssignees(
  controller: WorkController,
  channelId: string | undefined,
  revision?: unknown,
): Readonly<{ list?: readonly Assignable[] | undefined; failed: boolean }> {
  const [read, setRead] = useState<{
    channelId: string;
    list?: readonly Assignable[];
  }>();
  useEffect(() => {
    // Read again when the channels change: membership moves with them.
    void revision;
    if (!channelId) return;
    let live = true;
    controller.assignees(channelId).then(
      (list) => live && setRead({ channelId, list }),
      () => live && setRead({ channelId }),
    );
    return () => {
      live = false;
    };
  }, [controller, channelId, revision]);
  if (!read || read.channelId !== channelId) return { failed: false };
  return { list: read.list, failed: !read.list };
}

/** The task's history, read again after each change. */
export function useHistory(
  controller: WorkController,
  task: Task,
): readonly Revision[] | "failed" | undefined {
  const [history, setHistory] = useState<readonly Revision[] | "failed">();
  const { channelId, id, eventId } = task;
  useEffect(() => {
    void eventId;
    let live = true;
    controller.history(channelId, id).then(
      (list) => live && setHistory(list),
      () => live && setHistory("failed"),
    );
    return () => {
      live = false;
    };
  }, [controller, channelId, id, eventId]);
  return history;
}

/** What the board and a task need besides the task itself. */
export type BoardView = Readonly<{
  writable(channelId: string): boolean;
  members: ReadonlyMap<string, ReadonlySet<string>>;
  activity: ReadonlyMap<string, TaskActivity>;
  now: number;
}>;

export function useBoardView(board: BoardState): BoardView {
  const now = useNow();
  // A channel whose roster isn't read is left out, so nobody is reported
  // missing on a guess.
  const members = useMemo(
    () =>
      new Map(
        board.channels.flatMap(({ id, members }) =>
          members ? [[id, new Set(members)] as const] : [],
        ),
      ),
    [board.channels],
  );
  const writable = new Set(
    board.channels.filter((item) => item.writable).map((item) => item.id),
  );
  return {
    writable: (channelId) => writable.has(channelId),
    members,
    activity: board.activity,
    now,
  };
}
