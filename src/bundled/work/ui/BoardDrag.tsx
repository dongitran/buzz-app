import {
  type CollisionDetection,
  DragOverlay,
  pointerWithin,
  useDraggable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { DndContext } from "../../../shared/DndContext";
import { ReleasePointerSensor } from "../../../shared/ReleasePointerSensor";
import { TASK_STATUSES, type Task, type TaskStatus } from "../model/types";
import styles from "./Work.module.css";

// Held outside the component: a new object each render rebuilds the sensors.
const SENSOR = { activationConstraint: { distance: 6 } };

/** Columns scrolled out of sight reach past the board, under the open task. */
function useVisibleColumns(board: RefObject<HTMLDivElement | null>) {
  return useCallback<CollisionDetection>(
    (args) => {
      const point = args.pointerCoordinates;
      const box = board.current?.getBoundingClientRect();
      const inside =
        !!point &&
        !!box &&
        point.x >= box.left &&
        point.x <= box.right &&
        point.y >= box.top &&
        point.y <= box.bottom;
      return inside ? pointerWithin(args) : [];
    },
    [board],
  );
}

/** The card that follows the pointer. */
function Preview({ task }: { task: Task | undefined }) {
  return createPortal(
    <DragOverlay
      dropAnimation={null}
      style={{ zIndex: "var(--layer-tooltip)" }}
    >
      {task && (
        <div className={`${styles.dragged} text-body`}>{task.title}</div>
      )}
    </DragOverlay>,
    document.body,
  );
}

/**
 * The columns' area. Dragging a card to another column moves it as its menu
 * does, through the same action; there is no order within a column.
 */
export function BoardDrag({
  tasks,
  onMove,
  children,
}: {
  tasks: readonly Task[];
  onMove(task: Task, status: TaskStatus): void;
  children: ReactNode;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<Task>();
  const sensors = useSensors(useSensor(ReleasePointerSensor, SENSOR));
  const detect = useVisibleColumns(board);
  const taskOf = (id: unknown) => tasks.find((task) => task.id === id);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detect}
      accessibility={{ container: document.body }}
      onDragStart={({ active }) => setDragged(taskOf(active.id))}
      onDragCancel={() => setDragged(undefined)}
      onDragEnd={({ active, collisions }) => {
        setDragged(undefined);
        const task = taskOf(active.id);
        const over = collisions?.[0]?.id;
        const status = TASK_STATUSES.find((item) => item === over);
        if (task && status) onMove(task, status);
      }}
    >
      <div className={styles.board} ref={board}>
        {children}
      </div>
      <Preview task={dragged} />
    </DndContext>
  );
}

/** A list item that can be dragged by its body, not by its buttons. */
export function DraggableCard({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({
    id,
    disabled,
  });
  const press = (event: PointerEvent<HTMLLIElement>) => {
    const { target, currentTarget } = event;
    // Popups are portaled out of the card, yet React still bubbles to it.
    if (!(target instanceof Element) || !currentTarget.contains(target)) return;
    if (!target.closest("[data-no-drag]")) listeners?.onPointerDown?.(event);
  };
  return (
    <li
      ref={setNodeRef}
      data-dragging={isDragging || undefined}
      className={styles.draggable}
      onPointerDown={press}
    >
      {children}
    </li>
  );
}
