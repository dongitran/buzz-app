import { useState } from "react";
import {
  ListChecksIcon,
  PlusIcon,
} from "../../../shared/design-system/icons/index";
import { Button } from "../../../shared/design-system/ui/Button";
import { FullPageSurface } from "../../../shared/design-system/ui/FullPageSurface";
import {
  PanelHeader,
  PanelHeaderLabel,
} from "../../../shared/design-system/ui/PanelHeader";
import type { BoardState, WorkController } from "../data/controller";
import type { WorkLink } from "../model/link";
import { type TaskActions, useTaskActions } from "./actions";
import { Board, BoardNotice } from "./Board";
import { useBoard, useBoardView } from "./hooks";
import { ActionDialog } from "./ReviewSend";
import { TaskForm } from "./TaskForm";
import { TaskPanel } from "./TaskPanel";
import styles from "./Work.module.css";
import {
  type Filter,
  filteredChannel,
  filterTasks,
  useFilter,
  WorkFilters,
} from "./WorkFilters";

export type WorkPageProps = Readonly<{
  controller: WorkController;
  viewer: string;
  /** The page's address: a channel to show, or a task to open. */
  route: WorkLink;
  onRoute(route: WorkLink): void;
  onOpenThread(channelId: string, root: string): void;
}>;

export function WorkPage(props: WorkPageProps) {
  const { controller, viewer, route, onRoute } = props;
  const board = useBoard(controller);
  const actions = useTaskActions(controller);
  const [filter, setFilter] = useFilter(route);
  const [creating, setCreating] = useState(false);
  const writable = board.channels.filter((item) => item.writable);
  const preset = filteredChannel(filter);
  return (
    <FullPageSurface aria-label="Work">
      <div className={styles.surface}>
        <WorkHeader
          writable={!!writable.length}
          onNew={() => setCreating(true)}
        />
        {board.status === "ready" ? (
          <WorkBoard
            {...props}
            board={board}
            actions={actions}
            filter={filter}
            onFilter={setFilter}
          />
        ) : (
          <BoardNotice board={board} />
        )}
      </div>
      <ActionDialog question={actions.question} />
      {creating && (
        <TaskForm
          controller={controller}
          viewer={viewer}
          channels={writable}
          initial={{
            channelId: writable.find((item) => item.id === preset)?.id,
          }}
          onClose={() => setCreating(false)}
          onCreated={(channelId, taskId) => {
            setCreating(false);
            onRoute({ channelId, taskId });
          }}
        />
      )}
    </FullPageSurface>
  );
}

function WorkHeader({
  writable,
  onNew,
}: {
  /** Some channel can take a new task. */
  writable: boolean;
  onNew(): void;
}) {
  return (
    <PanelHeader
      title={
        <PanelHeaderLabel title="Work" icon={<ListChecksIcon size="1rem" />} />
      }
      actions={
        <Button size="sm" disabled={!writable} onClick={onNew}>
          <PlusIcon size={14} aria-hidden="true" /> New task
        </Button>
      }
    />
  );
}

function WorkBoard({
  board,
  actions,
  filter,
  onFilter,
  ...page
}: WorkPageProps & {
  board: BoardState;
  actions: TaskActions;
  filter: Filter;
  onFilter(filter: Filter): void;
}) {
  const { controller, viewer, route, onRoute, onOpenThread } = page;
  const view = useBoardView(controller, board);
  const open = route.channelId && route.taskId;
  return (
    <>
      <WorkFilters
        channels={board.channels}
        filter={filter}
        onChange={onFilter}
      />
      <div className={styles.body} data-detail={open ? "" : undefined}>
        <Board
          tasks={filterTasks(board.tasks, filter, viewer)}
          closedOmitted={board.closedOmitted}
          view={view}
          actions={actions}
          onOpen={(task) =>
            onRoute({ channelId: task.channelId, taskId: task.id })
          }
          onOpenThread={onOpenThread}
        />
        {route.channelId && route.taskId && (
          <TaskAside
            {...page}
            actions={actions}
            channelId={route.channelId}
            taskId={route.taskId}
          />
        )}
      </div>
    </>
  );
}

function TaskAside({
  controller,
  viewer,
  onRoute,
  onOpenThread,
  channelId,
  taskId,
  actions,
}: Omit<WorkPageProps, "route"> & {
  channelId: string;
  taskId: string;
  actions: TaskActions;
}) {
  return (
    <aside className={styles.detail} aria-label="Task">
      <TaskPanel
        key={taskId}
        controller={controller}
        viewer={viewer}
        channelId={channelId}
        taskId={taskId}
        actions={actions}
        onClose={() => onRoute({})}
        onOpenThread={onOpenThread}
      />
    </aside>
  );
}
