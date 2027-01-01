import { DotsThreeIcon } from "../../../shared/design-system/icons/index";
import { Avatar } from "../../../shared/design-system/ui/Avatar";
import { Badge } from "../../../shared/design-system/ui/Badge";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import {
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRoot,
  MenuTrigger,
} from "../../../shared/design-system/ui/Menu";
import { TASK_STATUSES, type Task, type TaskStatus } from "../model/types";
import type { TaskActions } from "./actions";
import {
  dueLabel,
  dueTone,
  localDay,
  PRIORITY_LABELS,
  STATUS_OPTIONS,
} from "./format";
import type { BoardView } from "./hooks";
import type { People } from "./people";
import { TaskWarnings } from "./TaskWarnings";
import styles from "./Work.module.css";

export type CardProps = Readonly<{
  task: Task;
  view: BoardView;
  people: People;
  actions: TaskActions;
  onOpen(task: Task): void;
  onOpenThread(channelId: string, root: string): void;
}>;

export function TaskCard(props: CardProps) {
  const { task, view, people, actions, onOpen } = props;
  const { assignee } = task.content;
  const editable = view.writable(task.channelId) && !task.readOnly;
  const members = view.members.get(task.channelId);
  return (
    <article className={styles.card} aria-label={task.title}>
      <div className={styles.cardHead}>
        <button
          type="button"
          data-task-id={task.id}
          className={`${styles.cardTitle} text-body`}
          onClick={() => onOpen(task)}
        >
          {task.title}
        </button>
        {editable && (
          <StatusMenu
            task={task}
            disabled={actions.busy(task.id)}
            onMove={(status) => void actions.move(task, status)}
          />
        )}
      </div>
      <CardDetails task={task} people={people} today={localDay(view.now)} />
      <TaskWarnings
        task={task}
        now={view.now}
        activity={view.activity.get(task.id)}
        absent={!!assignee && !!members && !members.has(assignee.pubkey)}
        locked={!editable || actions.busy(task.id)}
        agentName={assignee ? people.name(assignee.pubkey) : ""}
        actions={actions}
        onOpenThread={props.onOpenThread}
      />
    </article>
  );
}

function CardDetails({
  task,
  people,
  today,
}: {
  task: Task;
  people: People;
  today: string;
}) {
  const { assignee, priority, due } = task.content;
  const name = assignee ? people.name(assignee.pubkey) : "Unassigned";
  return (
    <div className={styles.meta}>
      <span className={styles.who}>
        {assignee && (
          <Avatar
            size="tiny"
            shape={assignee.agent ? "squircle" : "circle"}
            src={people.picture(assignee.pubkey)}
            alt=""
            fallback={name}
          />
        )}
        <span className="text-caption text-subtle">{name}</span>
      </span>
      {priority !== "none" && <Badge>{PRIORITY_LABELS[priority]}</Badge>}
      {due && (
        <Badge tone={dueTone(task, today)}>Due {dueLabel(due, today)}</Badge>
      )}
    </div>
  );
}

/** The card's status moves, for keyboards and narrow screens. */
function StatusMenu({
  task,
  disabled,
  onMove,
}: {
  task: Task;
  disabled: boolean;
  onMove(status: TaskStatus): void;
}) {
  return (
    <MenuRoot>
      <MenuTrigger
        render={
          <IconButton
            aria-label={`Move ${task.title}`}
            title="Move"
            size="xs"
            data-no-drag=""
            disabled={disabled}
            icon={<DotsThreeIcon size={16} aria-hidden="true" />}
          />
        }
      />
      <MenuPopup align="end" size="compact">
        <MenuGroup>
          <MenuGroupLabel>Move to</MenuGroupLabel>
          <MenuRadioGroup
            value={task.content.status}
            onValueChange={(value) => {
              const status = TASK_STATUSES.find((item) => item === value);
              if (status) onMove(status);
            }}
          >
            {STATUS_OPTIONS.map((option) => (
              <MenuRadioItem
                key={option.value}
                value={option.value}
                closeOnClick
              >
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
      </MenuPopup>
    </MenuRoot>
  );
}
