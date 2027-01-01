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

export function TaskButtons({
  task,
  viewer,
  locked,
  absent,
  actions,
}: {
  task: Task;
  viewer: string;
  locked: boolean;
  absent: boolean;
  actions: TaskActions;
}) {
  const [asking, setAsking] = useState(false);
  const buttons = taskButtons(task);
  const specs: Readonly<Record<TaskButton, Spec>> = {
    send: {
      label: sendLabel(task),
      run: () => void actions.send(task),
      sends: true,
      primary: true,
    },
    stop: { label: "Stop", run: () => void actions.stop(task) },
    approve: {
      label: "Approve",
      run: () => void actions.approve(task),
      primary: true,
    },
    requestChanges: {
      label: "Request changes",
      run: () => setAsking(true),
      sends: true,
    },
    reopen: {
      label: "Reopen",
      run: () => void actions.move(task, "todo"),
    },
    claim: { label: "Claim", run: () => void actions.claim(task, viewer) },
  };
  const requestChanges = async (comment: string): Promise<boolean> => {
    const sent = await actions.requestChanges(task, comment);
    if (sent) setAsking(false);
    return sent;
  };
  return (
    <>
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
      {asking && buttons.includes("requestChanges") && (
        <CommentBox
          label="What should change?"
          submit="Send changes"
          disabled={locked}
          onSubmit={requestChanges}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
