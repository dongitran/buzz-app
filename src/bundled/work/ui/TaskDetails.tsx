import { Button } from "../../../shared/design-system/ui/Button";
import type {
  ChannelOption,
  BoardState,
  WorkController,
} from "../data/controller";
import { attention } from "../model/attention";
import type { Task } from "../model/types";
import type { TaskActions } from "./actions";
import { CommentBox } from "./CommentBox";
import { useAssignees, useNow } from "./hooks";
import { usePeople } from "./people";
import { TaskButtons } from "./TaskButtons";
import { TaskFields } from "./TaskFields";
import { TaskHistory } from "./TaskHistory";
import { TaskText } from "./TaskText";
import { sendsAgain, TaskWarnings } from "./TaskWarnings";

export type DetailsProps = Readonly<{
  controller: WorkController;
  board: BoardState;
  task: Task;
  viewer: string;
  actions: TaskActions;
  onOpenThread(channelId: string, root: string): void;
}>;

/** Why this viewer can't change the task, if they can't. */
function lockedBecause(
  task: Task,
  board: BoardState,
  channel: ChannelOption | undefined,
): string | undefined {
  if (task.readOnly)
    return "This task was written in a newer or unreadable format, so it's read only.";
  return board.status === "ready" && !channel?.writable
    ? "You can only read this channel."
    : undefined;
}

/** What the viewer may do with the task, and who has it. */
function useTaskAccess({ controller, board, task, actions }: DetailsProps) {
  const assignees = useAssignees(controller, task.channelId, board.channels);
  const { assignee } = task.content;
  const people = usePeople(assignee ? [assignee.pubkey] : []);
  const channel = board.channels.find((item) => item.id === task.channelId);
  const editable = !!channel?.writable && !task.readOnly;
  return {
    assignees,
    editable,
    locked: !editable || actions.busy(task.id),
    absent:
      !!assignee &&
      !!assignees.list &&
      !assignees.list.some((item) => item.pubkey === assignee.pubkey),
    agentName: assignee ? people.name(assignee.pubkey) : "",
    reason: lockedBecause(task, board, channel),
  };
}

export function TaskDetails(props: DetailsProps) {
  const { controller, task, viewer, actions } = props;
  const { assignee } = task.content;
  const { assignees, editable, locked, absent, agentName, reason } =
    useTaskAccess(props);
  return (
    <>
      {reason && <p className="text-caption text-subtle">{reason}</p>}
      <TaskText task={task} locked={locked} actions={actions} />
      <TaskSteps
        {...props}
        locked={locked}
        absent={absent}
        agentName={agentName}
      />
      <TaskFields
        task={task}
        assignees={assignees}
        viewer={viewer}
        locked={locked}
        actions={actions}
      />
      {assignee?.agent && editable && !absent && (
        <CommentBox
          label={`Reply to ${agentName}`}
          submit="Reply"
          disabled={locked}
          onSubmit={(text) => actions.reply(task, text)}
        />
      )}
      <TaskHistory controller={controller} task={task} />
      {editable && (
        <DeleteButton task={task} locked={locked} actions={actions} />
      )}
    </>
  );
}

/** What to check on the task, and what can be done with it next. */
function TaskSteps({
  board,
  task,
  viewer,
  actions,
  onOpenThread,
  locked,
  absent,
  agentName,
}: DetailsProps & { locked: boolean; absent: boolean; agentName: string }) {
  const now = useNow();
  const activity = board.activity.get(task.id);
  return (
    <>
      <TaskWarnings
        task={task}
        now={now}
        activity={activity}
        absent={absent}
        locked={locked}
        agentName={agentName}
        actions={actions}
        onOpenThread={onOpenThread}
      />
      <TaskButtons
        task={task}
        viewer={viewer}
        locked={locked}
        absent={absent}
        actions={actions}
        sendOffered={sendsAgain(attention(task, now, activity))}
      />
    </>
  );
}

function DeleteButton({
  task,
  locked,
  actions,
}: {
  task: Task;
  locked: boolean;
  actions: TaskActions;
}) {
  return (
    <Button
      size="sm"
      variant="destructive"
      disabled={locked}
      onClick={() => void actions.remove(task)}
    >
      Delete task
    </Button>
  );
}
