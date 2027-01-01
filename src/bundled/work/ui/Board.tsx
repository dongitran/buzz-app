import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { ListChecksIcon } from "../../../shared/design-system/icons/index";
import { Button } from "../../../shared/design-system/ui/Button";
import { EmptyState } from "../../../shared/design-system/ui/EmptyState";
import { LoadingRegion } from "../../../shared/design-system/ui/LoadingRegion";
import type { BoardState } from "../data/controller";
import {
  CLOSED_STATUSES,
  TASK_STATUSES,
  type Task,
  type TaskStatus,
} from "../model/types";
import type { TaskActions } from "./actions";
import { BoardDrag, DraggableCard } from "./BoardDrag";
import { byUrgency, STATUS_LABELS } from "./format";
import type { BoardView } from "./hooks";
import { usePeople } from "./people";
import { TaskCard } from "./TaskCard";
import styles from "./Work.module.css";

export type BoardProps = Readonly<{
  tasks: readonly Task[];
  closedOmitted: boolean;
  view: BoardView;
  actions: TaskActions;
  onOpen(task: Task): void;
  onOpenThread(channelId: string, root: string): void;
}>;

function Board({ tasks, closedOmitted, ...card }: BoardProps) {
  const { view, actions } = card;
  const people = usePeople(
    tasks.flatMap((task) => task.content.assignee?.pubkey ?? []),
  );
  const fixed = (task: Task) =>
    !view.writable(task.channelId) || task.readOnly || actions.busy(task.id);
  return (
    <BoardDrag
      tasks={tasks}
      onMove={(task, status) => void actions.move(task, status)}
    >
      {TASK_STATUSES.map((status) => {
        const column = tasks
          .filter((task) => task.content.status === status)
          .sort(byUrgency);
        const omitted = closedOmitted && CLOSED_STATUSES.includes(status);
        return (
          <Column
            key={status}
            status={status}
            count={omitted ? undefined : column.length}
          >
            {omitted && (
              <li className="text-caption text-subtle">
                Too many tasks: closed ones aren't shown.
              </li>
            )}
            {column.map((task) => (
              <DraggableCard key={task.id} id={task.id} disabled={fixed(task)}>
                <TaskCard {...card} task={task} people={people} />
              </DraggableCard>
            ))}
          </Column>
        );
      })}
    </BoardDrag>
  );
}

function Column({
  status,
  count,
  children,
}: {
  status: TaskStatus;
  count: number | undefined;
  children: ReactNode;
}) {
  const label = STATUS_LABELS[status];
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      className={styles.column}
      aria-label={label}
      data-status={status}
      data-over={isOver || undefined}
    >
      <h3 className={`${styles.columnTitle} text-label`}>
        {label}
        {count !== undefined && (
          <span className="text-caption text-subtle">{count}</span>
        )}
      </h3>
      <ul className={styles.cards}>{children}</ul>
    </section>
  );
}

type NoTasksProps = Readonly<{
  /** Absent where the viewer can't add a task, which `reason` explains. */
  onNew: (() => void) | undefined;
  reason: string;
}>;

/** The columns, or the first step where there are no tasks at all. */
export function Columns({
  total,
  onNew,
  reason,
  ...board
}: BoardProps &
  NoTasksProps & {
    /** Tasks before any filter. */
    total: number;
  }) {
  if (!total && !board.closedOmitted)
    return <NoTasks onNew={onNew} reason={reason} />;
  return <Board {...board} />;
}

function NoTasks({ onNew, reason }: NoTasksProps) {
  return (
    <div className={styles.board}>
      <div className={styles.grow}>
        <EmptyState
          icon={<ListChecksIcon size={24} aria-hidden="true" />}
          title="No tasks yet"
          description={onNew ? undefined : reason}
          action={onNew && <Button onClick={onNew}>Create a task</Button>}
        />
      </div>
    </div>
  );
}

/** What stands in for the board while it can't be shown. */
export function BoardNotice({
  board,
  onRetry,
}: {
  board: BoardState;
  onRetry(): void;
}) {
  if (board.status === "loading")
    return (
      <LoadingRegion pending label="Loading tasks…">
        {null}
      </LoadingRegion>
    );
  const unsupported = board.status === "unsupported";
  return (
    <EmptyState
      icon={<ListChecksIcon size={24} aria-hidden="true" />}
      title={
        unsupported
          ? "Work isn't available in this community"
          : "Tasks couldn't load"
      }
      description={
        unsupported ? "Its relay can't keep tasks yet." : board.error
      }
      action={!unsupported && <Button onClick={onRetry}>Retry</Button>}
    />
  );
}
