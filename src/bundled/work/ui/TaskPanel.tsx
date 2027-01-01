import {
  ListChecksIcon,
  TrashIcon,
  XIcon,
} from "../../../shared/design-system/icons/index";
import { Button } from "../../../shared/design-system/ui/Button";
import { EmptyState } from "../../../shared/design-system/ui/EmptyState";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import { LoadingRegion } from "../../../shared/design-system/ui/LoadingRegion";
import { relativeTimestamp } from "../../../shared/relative-timestamp";
import type {
  BoardState,
  WatchedRead,
  WorkController,
} from "../data/controller";
import type { TaskRead } from "../model/types";
import type { TaskActions } from "./actions";
import { useBoard, useTaskRead } from "./hooks";
import { usePeople } from "./people";
import { TaskDetails } from "./TaskDetails";
import styles from "./Work.module.css";

export type PanelProps = Readonly<{
  controller: WorkController;
  viewer: string;
  channelId: string;
  taskId: string;
  actions: TaskActions;
  /** Absent where the host frame closes the panel. */
  onClose?: (() => void) | undefined;
  onOpenThread(channelId: string, root: string): void;
}>;

/** One task, kept current: its fields, actions and history. */
export function TaskPanel(props: PanelProps) {
  const { controller, channelId, taskId, onClose, onOpenThread } = props;
  const { read, retry } = useTaskRead(controller, channelId, taskId);
  const board = useBoard(controller);
  const channel = board.channels.find((item) => item.id === channelId);
  const root = read?.state === "live" ? read.task.root : undefined;
  return (
    <div className={styles.stack}>
      <div className={styles.row}>
        <span className={`${styles.grow} text-caption text-subtle`}>
          {channel ? `#${channel.name}` : "Task"}
        </span>
        {root && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => onOpenThread(channelId, root)}
          >
            Open thread
          </Button>
        )}
        {onClose && (
          <IconButton
            aria-label="Close task"
            title="Close"
            size="xs"
            icon={<XIcon size={16} aria-hidden="true" />}
            onClick={onClose}
          />
        )}
      </div>
      <TaskBody {...props} read={read} board={board} retry={retry} />
    </div>
  );
}

function TaskBody({
  read,
  board,
  retry,
  ...props
}: PanelProps & {
  read: WatchedRead | undefined;
  board: BoardState;
  retry(): void;
}) {
  if (!read)
    return (
      <LoadingRegion pending label="Loading task…">
        {null}
      </LoadingRegion>
    );
  if (read.state === "live")
    return <TaskDetails {...props} board={board} task={read.task} />;
  if (read.state === "deleted")
    return <DeletedTask read={read} board={board} actions={props.actions} />;
  if (read.state === "failed")
    return (
      <EmptyState
        icon={<ListChecksIcon size={24} aria-hidden="true" />}
        title="Couldn't load this task"
        action={<Button onClick={retry}>Retry</Button>}
      />
    );
  return (
    <EmptyState
      icon={<ListChecksIcon size={24} aria-hidden="true" />}
      title="Task not found"
    />
  );
}

function DeletedTask({
  read,
  board,
  actions,
}: {
  read: Extract<TaskRead, { state: "deleted" }>;
  board: BoardState;
  actions: TaskActions;
}) {
  const name = usePeople([read.by]).name(read.by);
  const writable = board.channels.some(
    (item) => item.id === read.channelId && item.writable,
  );
  return (
    <EmptyState
      icon={<TrashIcon size={24} aria-hidden="true" />}
      title="Task deleted"
      description={`${name} deleted it ${relativeTimestamp(read.at)}.`}
      action={
        writable && (
          <Button
            disabled={actions.busy(read.id)}
            onClick={() => void actions.restore(read.channelId, read.id)}
          >
            Restore
          </Button>
        )
      }
    />
  );
}
