import { Button } from "../../../shared/design-system/ui/Button";
import {
  type Attention,
  attention,
  type TaskActivity,
} from "../model/attention";
import { nudgeMessage } from "../model/message";
import type { Task } from "../model/types";
import type { TaskActions } from "./actions";
import { ATTENTION } from "./format";
import styles from "./Work.module.css";

type Fixing = Readonly<{
  task: Task;
  /** Writing is unavailable, or another action on this task is under way. */
  locked: boolean;
  /** The assignee is no longer in the channel, so nothing can be sent. */
  absent: boolean;
  agentName: string;
  actions: TaskActions;
  onOpenThread(channelId: string, root: string): void;
}>;

/** Whether the button of this warning sends the task again. */
export const sendsAgain = (code: Attention | undefined): boolean =>
  !!code && code !== "repliedNotUpdated" && code !== "replyNotDelivered";

/** What a person should check on a task, with the button that answers it. */
export function TaskWarnings({
  now,
  activity,
  ...fixing
}: Fixing & { now: number; activity: TaskActivity | undefined }) {
  const { task, absent } = fixing;
  const code = attention(task, now, activity);
  const { assignee, status, blockedBy } = task.content;
  const waiting =
    !code && !!assignee?.agent && status === "blocked" && blockedBy === "agent";
  return (
    <>
      {code && <AttentionNote code={code} {...fixing} />}
      {waiting && <p className="text-caption">Waiting for your reply</p>}
      {absent && <p className="text-caption">Not in this channel</p>}
    </>
  );
}

function AttentionNote({
  code,
  task,
  locked,
  absent,
  agentName,
  actions,
  onOpenThread,
}: Fixing & { code: Attention }) {
  const { text, button } = ATTENTION[code];
  const reads = code === "repliedNotUpdated";
  const fix = () => {
    if (reads) {
      if (task.root) onOpenThread(task.channelId, task.root);
      return;
    }
    if (code === "replyNotDelivered")
      void actions.reply(task, nudgeMessage(agentName));
    // A changed text is always shown again before it is sent.
    else void actions.send(task, code === "changedSinceSent");
  };
  return (
    <p className={styles.note}>
      <span className="text-caption">{text}</span>
      <Button
        size="xs"
        variant="outline-subtle"
        shape="capsule"
        data-no-drag=""
        disabled={reads ? !task.root : locked || absent}
        onClick={fix}
      >
        {button}
      </Button>
    </p>
  );
}
