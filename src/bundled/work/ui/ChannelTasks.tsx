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
import { Board, BoardNotice } from "./Board";
import { useBoard, useBoardView } from "./hooks";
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
  if (board.status !== "ready") return <BoardNotice board={board} />;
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
}: Props & {
  channel: ChannelOption;
  actions: TaskActions;
  selected: string | undefined;
  onSelect(taskId: string): void;
}) {
  const board = useBoard(controller);
  const view = useBoardView(controller, board);
  if (selected)
    return (
      <div className={styles.fill}>
        <TaskPanel
          key={selected}
          controller={controller}
          viewer={viewer}
          channelId={channel.id}
          taskId={selected}
          actions={actions}
          onOpenThread={onOpenThread}
        />
      </div>
    );
  return (
    <div className={styles.body}>
      <Board
        tasks={board.tasks.filter((task) => task.channelId === channel.id)}
        closedOmitted={board.closedOmitted}
        view={view}
        actions={actions}
        onOpen={(task) => onSelect(task.id)}
        onOpenThread={onOpenThread}
      />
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
      {open ? (
        <Button size="sm" variant="ghost" onClick={onBack}>
          <CaretLeftIcon size={14} aria-hidden="true" /> Back to board
        </Button>
      ) : (
        <Button size="sm" disabled={!writable} onClick={onNew}>
          <PlusIcon size={14} aria-hidden="true" /> New task
        </Button>
      )}
    </div>
  );
}
