import type { Ref } from "react";
import type { BoardState } from "../data/controller";
import type { TaskActions } from "./actions";
import { Columns } from "./Board";
import { useBoardView, useTaskFocus } from "./hooks";
import { TaskPanel } from "./TaskPanel";
import styles from "./Work.module.css";
import { type Filter, filterTasks, WorkFilters } from "./WorkFilters";
import type { WorkPageProps } from "./WorkPage";

type Props = WorkPageProps &
  Readonly<{
    board: BoardState;
    actions: TaskActions;
    filter: Filter;
    onFilter(filter: Filter): void;
    /** Absent when no channel can take a new task. */
    onNew: (() => void) | undefined;
  }>;

/** The page's filters and board, with the task of its address beside them. */
export function WorkBoard({
  board,
  actions,
  filter,
  onFilter,
  onNew,
  ...page
}: Props) {
  const { viewer, route, onRoute, onOpenThread } = page;
  const view = useBoardView(board);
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
        <Columns
          total={board.tasks.length}
          onNew={onNew}
          reason="Join a stream channel you can post in to create tasks."
          tasks={filterTasks(board.tasks, filter, viewer)}
          closedOmitted={board.closedOmitted}
          view={view}
          actions={actions}
          onOpen={({ channelId, id }) => onRoute({ channelId, taskId: id })}
          onOpenThread={onOpenThread}
        />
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
