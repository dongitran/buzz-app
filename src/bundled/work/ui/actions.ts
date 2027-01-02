import { useRef, useState } from "react";
import { useToastNotification } from "../../../shared/design-system/ui/Toast";
import type { WorkController } from "../data/controller";
import { asksBeforeMove, sendOnAssign } from "../model/rules";
import type {
  ActionResult,
  Assignee,
  Task,
  TaskAction,
  TaskPatch,
  TaskStatus,
} from "../model/types";

type Choice = "send" | "keep" | undefined;
type Keep = "Move only" | "Assign only";

/** A question asked before something is sent to an agent. */
export type Question =
  | Readonly<{
      step: "ask";
      task: Task;
      /** The agent that would get the task. */
      agent: string;
      /** The choice that changes the task without sending. */
      keep: Keep;
      answer(choice: Choice): void;
    }>
  | Readonly<{
      step: "review";
      task: Task;
      /** Who else wrote the title or description, if anyone. */
      editor: string | undefined;
      answer(send: boolean): void;
    }>;

/** Everything a task surface does. Each resolves true once the change is made. */
export type TaskActions = Readonly<{
  question: Question | undefined;
  busy(taskId: string): boolean;
  /** `review` shows the text first even when nobody else wrote it. */
  send(task: Task, review?: boolean): Promise<boolean>;
  move(task: Task, status: TaskStatus): Promise<boolean>;
  assign(task: Task, assignee: Assignee | undefined): Promise<boolean>;
  claim(task: Task, viewer: string): Promise<boolean>;
  stop(task: Task): Promise<boolean>;
  approve(task: Task): Promise<boolean>;
  requestChanges(task: Task, comment: string): Promise<boolean>;
  /** `base` is the task as it was when the person began editing. */
  edit(base: Task, patch: TaskPatch): Promise<boolean>;
  reply(task: Task, text: string): Promise<boolean>;
  /** Deletes and offers Undo. */
  remove(task: Task): Promise<boolean>;
  restore(channelId: string, id: string): Promise<boolean>;
}>;

const WARNINGS = {
  notSent: "Saved, but the message didn't go out.",
  notStopped: "Saved, but the stop message didn't go out.",
} as const;

function noticeFor(
  result: ActionResult,
  kind: TaskAction["kind"] | "restore",
): Readonly<{ text: string; tone: "success" | "error" | "info" }> | undefined {
  if (!result.ok) return { text: result.message, tone: "error" };
  if (result.warning) return { text: WARNINGS[result.warning], tone: "error" };
  if (kind === "stop")
    return result.stopSent
      ? {
          text: "Stop sent. The agent stops at once only for people it listens to.",
          tone: "info",
        }
      : undefined;
  return kind === "reply"
    ? { text: "Reply sent.", tone: "success" }
    : undefined;
}

/** One action at a time per task; failures and warnings are shown as toasts. */
function useRunner(controller: WorkController) {
  const notify = useToastNotification();
  const running = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );
  async function exclusive<T>(
    taskId: string,
    work: () => Promise<T>,
  ): Promise<T | undefined> {
    if (running.current.has(taskId)) return undefined;
    running.current.add(taskId);
    setBusy(new Set(running.current));
    try {
      return await work();
    } catch {
      notify("That didn't work. Try again.", "error");
      return undefined;
    } finally {
      running.current.delete(taskId);
      setBusy(new Set(running.current));
    }
  }
  async function settle(
    taskId: string,
    kind: TaskAction["kind"] | "restore",
    call: () => Promise<ActionResult>,
  ): Promise<boolean> {
    const done = await exclusive(taskId, async (): Promise<boolean> => {
      const result = await call();
      const notice = noticeFor(result, kind);
      if (notice) notify(notice.text, notice.tone);
      return result.ok;
    });
    return done === true;
  }
  return {
    notify,
    exclusive,
    busy: (taskId: string) => busy.has(taskId),
    run: (task: Task, action: TaskAction) =>
      settle(task.id, action.kind, () => controller.run(task, action)),
    restore: (channelId: string, id: string) =>
      settle(id, "restore", () => controller.restore(channelId, id)),
  };
}

function useQuestions() {
  const [question, setQuestion] = useState<Question>();
  const ask = (task: Task, agent: string, keep: Keep) =>
    new Promise<Choice>((resolve) => {
      const answer = (choice: Choice) => {
        setQuestion(undefined);
        resolve(choice);
      };
      setQuestion({ step: "ask", task, agent, keep, answer });
    });
  const review = (task: Task, editor: string | undefined) =>
    new Promise<boolean>((resolve) => {
      const answer = (send: boolean) => {
        setQuestion(undefined);
        resolve(send);
      };
      setQuestion({ step: "review", task, editor, answer });
    });
  return { question, ask, review };
}

type Tools = Readonly<{
  ask: ReturnType<typeof useQuestions>["ask"];
  run(task: Task, action: TaskAction): Promise<boolean>;
  /** Runs an action that sends, once the person saw what others wrote. */
  send(task: Task, action: TaskAction): Promise<boolean>;
}>;

async function moveTask(
  tools: Tools,
  task: Task,
  status: TaskStatus,
): Promise<boolean> {
  if (status === task.content.status) return true;
  const { assignee } = task.content;
  let send = false;
  if (assignee && asksBeforeMove(task, status)) {
    const choice = await tools.ask(task, assignee.pubkey, "Move only");
    if (!choice) return false;
    send = choice === "send";
  }
  const action = { kind: "move", status, send } as const;
  return send ? tools.send(task, action) : tools.run(task, action);
}

async function assignTask(
  tools: Tools,
  task: Task,
  assignee: Assignee | undefined,
): Promise<boolean> {
  if (assignee?.pubkey === task.content.assignee?.pubkey) return true;
  const { status, blockedBy } = task.content;
  const how = assignee?.agent ? sendOnAssign(status, blockedBy) : "never";
  let send = how === "send";
  if (how === "ask" && assignee) {
    const choice = await tools.ask(task, assignee.pubkey, "Assign only");
    if (!choice) return false;
    send = choice === "send";
  }
  const action = { kind: "assign", assignee, send } as const;
  return send ? tools.send(task, action) : tools.run(task, action);
}

/** The actions of one surface; render its `question` with `ActionDialog`. */
export function useTaskActions(controller: WorkController): TaskActions {
  const runner = useRunner(controller);
  const { question, ask, review } = useQuestions();
  const send = async (
    task: Task,
    action: TaskAction,
    always = false,
  ): Promise<boolean> => {
    const read = await runner.exclusive(task.id, () =>
      controller.textEditedByOther(task).then((editor) => ({ editor })),
    );
    if (!read) return false;
    // Text someone else wrote goes out in this person's name: show it first.
    if ((read.editor || always) && !(await review(task, read.editor)))
      return false;
    return runner.run(task, action);
  };
  const tools: Tools = { ask, run: runner.run, send };
  const remove = async (task: Task): Promise<boolean> => {
    const removed = await runner.run(task, { kind: "delete" });
    const undo = () => void runner.restore(task.channelId, task.id);
    if (removed)
      runner.notify("Task deleted.", "info", { label: "Undo", onClick: undo });
    return removed;
  };
  return {
    question,
    busy: runner.busy,
    send: (task, always) => send(task, { kind: "send" }, always),
    requestChanges: (task, comment) => {
      const action = { kind: "requestChanges", comment } as const;
      // A person gets only the comment and title, not a request to act on.
      return task.content.assignee?.agent
        ? send(task, action)
        : runner.run(task, action);
    },
    move: (task, status) => moveTask(tools, task, status),
    assign: (task, assignee) => assignTask(tools, task, assignee),
    claim: (task, viewer) => {
      const assignee = { pubkey: viewer, agent: false };
      return runner.run(task, { kind: "assign", assignee, send: false });
    },
    stop: (task) => runner.run(task, { kind: "stop" }),
    approve: (task) => runner.run(task, { kind: "approve" }),
    edit: (base, patch) => runner.run(base, { kind: "edit", patch }),
    reply: (task, text) => runner.run(task, { kind: "reply", text }),
    remove,
    restore: runner.restore,
  };
}
