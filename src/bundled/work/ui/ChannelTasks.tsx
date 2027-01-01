import { useState } from "react";
import {
  CaretLeftIcon,
  ListChecksIcon,
  PlusIcon,
} from "../../../shared/design-system/icons/index";
import { Button } from "../../../shared/design-system/ui/Button";
import { EmptyState } from "../../../shared/design-system/ui/EmptyState";
import type { ChannelOption, WorkController } from "../data/controller";
import { type TaskActions, useTaskActions } from "./actions";
import { Board, BoardNotice, NoTasks } from "./Board";
import { useBoard, useBoardView, useTaskFocus } from "./hooks";
import { ActionDialog } from "./ReviewSend";
import { TaskForm } from "./TaskForm";
import { TaskPanel } from "./TaskPanel";
import styles from "./Work.module.css";

type Props = Readonly<{
  controller: WorkController;
  viewer: string;
  channelId: string;
  onOpenThread(channelId: string, root: string): void;
}>;

/** A channel's board, with a task opened in its place. */
export function ChannelTasks(props: Props) {
  const { controller, channelId } = props;
  const board = useBoard(controller);
  const channel = board.channels.find((item) => item.id === channelId);
  if (board.status !== "ready")
    return <BoardNotice board={board} onRetry={controller.retry} />;
  if (!channel)
    return (
      <EmptyState
        icon={<ListChecksIcon size={24} aria-hidden="true" />}
        title="Tasks aren't available in this channel"
      />
    );
  return <ChannelBoard {...props} channel={channel} />;
}

function ChannelBoard(props: Props & { channel: ChannelOption }) {
  const { controller, viewer, channel } = props;
  const actions = useTaskActions(controller);
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  return (
    <div className={styles.surface}>
      <Toolbar
        open={!!selected}
        writable={channel.writable}
        onBack={() => setSelected(undefined)}
        onNew={() => setCreating(true)}
      />
      <Content
        {...props}
        actions={actions}
        selected={selected}
        onSelect={setSelected}
        onNew={() => setCreating(true)}
      />
      <ActionDialog question={actions.question} />
      {creating && (
        <TaskForm
          controller={controller}
          viewer={viewer}
          channels={[channel]}
          initial={{ channelId: channel.id }}
          onClose={() => setCreating(false)}
          onCreated={(_channelId, taskId) => {
            setCreating(false);
            setSelected(taskId);
          }}
        />
      )}
    </div>
  );
}

/** The channel's board, or the task opened from it. */
function Content({
  controller,
  viewer,
  channel,
  onOpenThread,
  actions,
  selected,
  onSelect,
  onNew,
}: Props & {
  channel: ChannelOption;
  actions: TaskActions;
  selected: string | undefined;
  onSelect(taskId: string): void;
  onNew(): void;
}) {
  const board = useBoard(controller);
  const view = useBoardView(controller, board);
  const focus = useTaskFocus(selected);
  if (selected)
    return (
      <section
        className={styles.fill}
        aria-label="Task"
        ref={focus.panel}
        tabIndex={-1}
      >
        <TaskPanel
          key={selected}
          controller={controller}
          viewer={viewer}
          channelId={channel.id}
          taskId={selected}
          actions={actions}
          onOpenThread={onOpenThread}
        />
      </section>
    );
  const tasks = board.tasks.filter((task) => task.channelId === channel.id);
  return (
    <div className={styles.body} ref={focus.board} tabIndex={-1}>
      {tasks.length || board.closedOmitted ? (
        <Board
          tasks={tasks}
          closedOmitted={board.closedOmitted}
          view={view}
          actions={actions}
          onOpen={(task) => onSelect(task.id)}
          onOpenThread={onOpenThread}
        />
      ) : (
        <NoTasks
          onNew={channel.writable ? onNew : undefined}
          reason="You can read this channel, but not add tasks to it."
        />
      )}
    </div>
  );
}

function Toolbar({
  open,
  writable,
  onBack,
  onNew,
}: {
  /** A task is shown instead of the board. */
  open: boolean;
  writable: boolean;
  onBack(): void;
  onNew(): void;
}) {
  return (
    <div className={styles.toolbar}>
      {/* Keys keep one button from turning into the other under the focus. */}
      {open ? (
        <Button key="back" size="sm" variant="ghost" onClick={onBack}>
          <CaretLeftIcon size={14} aria-hidden="true" /> Back to board
        </Button>
      ) : (
        <Button key="new" size="sm" disabled={!writable} onClick={onNew}>
          <PlusIcon size={14} aria-hidden="true" /> New task
        </Button>
      )}
    </div>
  );
}
