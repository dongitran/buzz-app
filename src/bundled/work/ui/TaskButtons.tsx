import { useState } from "react";
import { Button } from "../../../shared/design-system/ui/Button";
import { type TaskButton, taskButtons } from "../model/rules";
import type { Task } from "../model/types";
import type { TaskActions } from "./actions";
import { CommentBox } from "./CommentBox";
import { sendLabel } from "./format";
import styles from "./Work.module.css";

type Spec = Readonly<{
  label: string;
  run(): void;
  /** Reaches the assignee, so it needs them in the channel. */
  sends?: boolean;
  primary?: boolean;
}>;

function specsOf(
  task: Task,
  viewer: string,
  actions: TaskActions,
  askChanges: () => void,
): Readonly<Record<TaskButton, Spec>> {
  return {
    send: {
      label: sendLabel(task),
      run: () => void actions.send(task),
      sends: true,
      // Reviewed work is approved or sent back; sending again is the exception.
      primary: task.content.status !== "in_review",
    },
    stop: { label: "Stop", run: () => void actions.stop(task) },
    approve: {
      label: "Approve",
      run: () => void actions.approve(task),
      primary: true,
    },
    requestChanges: {
      label: "Request changes",
      run: askChanges,
      sends: true,
    },
    reopen: {
      label: "Reopen",
      run: () => void actions.move(task, "todo"),
    },
    claim: { label: "Claim", run: () => void actions.claim(task, viewer) },
  };
}

type ButtonsProps = Readonly<{
  task: Task;
  viewer: string;
  locked: boolean;
  absent: boolean;
  actions: TaskActions;
  /** A warning above already sends, and shows a changed text first. */
  sendOffered: boolean;
}>;

export function TaskButtons({
  task,
  viewer,
  locked,
  absent,
  actions,
  sendOffered,
}: ButtonsProps) {
  const [asking, setAsking] = useState(false);
  const buttons = taskButtons(task).filter(
    (button) => !(sendOffered && button === "send"),
  );
  const specs = specsOf(task, viewer, actions, () => setAsking(true));
  return (
    <>
      {/* An empty row would still take its place in the panel. */}
      {buttons.length > 0 && (
        <div className={styles.row}>
          {buttons.map((button) => (
            <Button
              key={button}
              size="sm"
              variant={specs[button].primary ? "prominent" : "subtle"}
              disabled={locked || (absent && specs[button].sends)}
              onClick={specs[button].run}
            >
              {specs[button].label}
            </Button>
          ))}
          {task.content.status === "backlog" && buttons.includes("send") && (
            <span className="text-caption text-subtle">
              Parked in Backlog, not sent
            </span>
          )}
        </div>
      )}
      {asking && buttons.includes("requestChanges") && (
        <ChangesBox
          task={task}
          locked={locked}
          actions={actions}
          onDone={() => setAsking(false)}
        />
      )}
    </>
  );
}

function ChangesBox({
  task,
  locked,
  actions,
  onDone,
}: {
  task: Task;
  locked: boolean;
  actions: TaskActions;
  onDone(): void;
}) {
  const submit = async (comment: string): Promise<boolean> => {
    const sent = await actions.requestChanges(task, comment);
    if (sent) onDone();
    return sent;
  };
  return (
    <CommentBox
      label="What should change?"
      submit="Send changes"
      disabled={locked}
      onSubmit={submit}
      onCancel={onDone}
    />
  );
}
