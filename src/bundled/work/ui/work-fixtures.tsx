// A controller that keeps its board in memory, for the Work UI's tests.
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import type { RelaySession } from "../../../features/relay/session";
import { ToastProvider } from "../../../shared/design-system/ui/Toast";
import type { BoardState, WorkController } from "../data/controller";
import type { ActionResult, Task, TaskContent, TaskRead } from "../model/types";
import { PeopleSession } from "./people";

export const ME = "a".repeat(64);
export const BEA = "b".repeat(64);
export const SCOUT = "c".repeat(64);
export const OPS = "11111111-1111-4111-8111-111111111111";

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function task(
  n: number,
  title: string,
  content: Partial<TaskContent> = {},
): Task {
  return {
    id: uuid(n),
    channelId: OPS,
    eventId: `${n}`.repeat(64),
    title,
    updatedBy: ME,
    content: {
      v: 1,
      description: "",
      status: "todo",
      priority: "none",
      seq: 0,
      createdBy: ME,
      createdAt: 1,
      updatedAt: 1,
      ...content,
    },
    extraContent: {},
    extraTags: [],
    readOnly: false,
  };
}

/** A watch must answer the same object until the board changes. */
function taskReads(tasks: () => readonly Task[]) {
  const held = new Map<string, TaskRead>();
  return {
    of(id: string): TaskRead {
      const found = tasks().find((item) => item.id === id);
      const read: TaskRead =
        held.get(id) ??
        (found ? { state: "live", task: found } : { state: "missing" });
      held.set(id, read);
      return read;
    },
    clear: () => held.clear(),
  };
}

/** The writes, which every test can inspect; each succeeds. */
function writeMocks() {
  const done = async (base: Task): Promise<ActionResult> => ({
    ok: true,
    task: base,
  });
  return {
    run: vi.fn<WorkController["run"]>(done),
    create: vi.fn<WorkController["create"]>(async () => done(task(9, "New"))),
    restore: vi.fn<WorkController["restore"]>(async () =>
      done(task(9, "Back")),
    ),
    textEditedByOther: vi.fn<WorkController["textEditedByOther"]>(
      async () => undefined,
    ),
  };
}

export function fakeController(
  initial: Partial<BoardState> = {},
  overrides: Partial<WorkController> = {},
) {
  let board: BoardState = {
    status: "ready",
    channels: [{ id: OPS, name: "ops", writable: true }],
    tasks: [],
    closedOmitted: false,
    activity: new Map(),
    ...initial,
  };
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const reads = taskReads(() => board.tasks);
  const mocks = writeMocks();
  const controller: WorkController = {
    snapshot: () => board,
    subscribe,
    watch: (_channelId, id) => ({
      snapshot: () => reads.of(id),
      subscribe,
      retry: () => {},
    }),
    threadTask: (_channelId, rootId) => ({
      snapshot: () => board.tasks.find((item) => item.root === rootId),
      subscribe,
    }),
    retry: vi.fn(),
    history: async () => [],
    findByRoot: async () => ({ state: "missing" }),
    assignees: async () => [
      { pubkey: ME, name: "Me", agent: false },
      { pubkey: SCOUT, name: "Scout", agent: true },
    ],
    ...mocks,
    ...overrides,
  };
  return {
    ...mocks,
    controller,
    set(next: Partial<BoardState>) {
      board = { ...board, ...next };
      reads.clear();
      for (const listener of listeners) listener();
    },
  };
}

const NAMES: Readonly<Record<string, string>> = {
  [ME]: "Me",
  [BEA]: "Bea",
  [SCOUT]: "Scout",
};
// Only what names and pictures read.
const session = {
  names: {
    resolve: (pubkey: string, fallback: string) => NAMES[pubkey] ?? fallback,
    subscribe: () => () => {},
    snapshot: () => 0,
  },
  media: () => undefined,
} as unknown as RelaySession;

export function renderWork(ui: ReactElement) {
  return render(
    <PeopleSession value={session}>
      <ToastProvider>{ui}</ToastProvider>
    </PeopleSession>,
  );
}

/** jsdom lacks what popups and toasts ask of the browser. */
export function stubBrowser() {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  HTMLElement.prototype.showPopover = function () {
    this.style.display = "block";
  };
}

export function restoreBrowser() {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
}
