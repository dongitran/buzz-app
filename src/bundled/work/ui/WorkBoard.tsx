import type { Ref } from "react";
import type { BoardState } from "../data/controller";
import type { TaskActions } from "./actions";
import { Board, NoTasks } from "./Board";
import { useBoardView, useTaskFocus } from "./hooks";
import { TaskPanel } from "./TaskPanel";
import styles from "./Work.module.css";
import { type Filter, filterTasks, WorkFilters } from "./WorkFilters";
import type { WorkPageProps } from "./WorkPage";

/** The page's filters and board, with the task of its address beside them. */
export function WorkBoard({
  board,
  actions,
  filter,
  onFilter,
  onNew,
  ...page
}: WorkPageProps & {
  board: BoardState;
  actions: TaskActions;
  filter: Filter;
  onFilter(filter: Filter): void;
  /** Absent when no channel can take a new task. */
  onNew: (() => void) | undefined;
}) {
  const { controller, viewer, route, onRoute, onOpenThread } = page;
  const view = useBoardView(controller, board);
  const open = route.channelId && route.taskId;
  const focus = useTaskFocus(open ? route.taskId : undefined);
  return (
    <>
      <WorkFilters
        channels={board.channels}
        filter={filter}
        onChange={onFilter}
      />
      <div
        className={styles.body}
        data-detail={open ? "" : undefined}
        ref={focus.board}
        tabIndex={-1}
      >
        {board.tasks.length || board.closedOmitted ? (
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
        ) : (
          <NoTasks
            onNew={onNew}
            reason="Join a stream channel you can post in to create tasks."
          />
        )}
        {route.channelId && route.taskId && (
          <TaskAside
            {...page}
            panel={focus.panel}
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
  panel,
}: Omit<WorkPageProps, "route"> & {
  channelId: string;
  taskId: string;
  actions: TaskActions;
  panel: Ref<HTMLElement>;
}) {
  return (
    <aside
      className={styles.detail}
      aria-label="Task"
      ref={panel}
      tabIndex={-1}
    >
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
