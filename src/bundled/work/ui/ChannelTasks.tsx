import { useState } from "react";
import {
  CaretLeftIcon,
  ListChecksIcon,
  PlusIcon,
} from "../../../shared/design-system/icons/index";
import { Button } from "../../../shared/design-system/ui/Button";
import { EmptyState } from "../../../shared/design-system/ui/EmptyState";
import type { ChannelOption, WorkController } from "../data/controller";
import { useTaskActions } from "./actions";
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

function ChannelBoard({
  controller,
  viewer,
  channel,
  onOpenThread,
}: Props & { channel: ChannelOption }) {
  const board = useBoard(controller);
  const view = useBoardView(controller, board);
  const actions = useTaskActions(controller);
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState(false);
  return (
    <div className={styles.surface}>
      <div className={styles.toolbar}>
        {selected ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelected(undefined)}
          >
            <CaretLeftIcon size={14} aria-hidden="true" /> Back to board
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!channel.writable}
            onClick={() => setCreating(true)}
          >
            <PlusIcon size={14} aria-hidden="true" /> New task
          </Button>
        )}
      </div>
      {selected ? (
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
      ) : (
        <div className={styles.body}>
          <Board
            tasks={board.tasks.filter((task) => task.channelId === channel.id)}
            closedOmitted={board.closedOmitted}
            view={view}
            actions={actions}
            onOpen={(task) => setSelected(task.id)}
            onOpenThread={onOpenThread}
          />
        </div>
      )}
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
