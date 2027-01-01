import { useState } from "react";
import { Button } from "../../../shared/design-system/ui/Button";
import { Field } from "../../../shared/design-system/ui/Field";
import { Input } from "../../../shared/design-system/ui/Input";
import { Select } from "../../../shared/design-system/ui/Select";
import type { Assignable } from "../data/controller";
import { TASK_PRIORITIES, TASK_STATUSES, type Task } from "../model/types";
import type { TaskActions } from "./actions";
import { AssigneePicker } from "./AssigneePicker";
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from "./format";
import styles from "./Work.module.css";

export function TaskFields({
  task,
  assignees,
  viewer,
  locked,
  actions,
}: {
  task: Task;
  assignees: Readonly<{
    list?: readonly Assignable[] | undefined;
    failed: boolean;
  }>;
  viewer: string;
  locked: boolean;
  actions: TaskActions;
}) {
  const { due, assignee } = task.content;
  return (
    <div className={styles.stack}>
      <StatusSelect task={task} locked={locked} actions={actions} />
      <AssigneePicker
        assignees={assignees.list}
        failed={assignees.failed}
        value={assignee}
        viewer={viewer}
        disabled={locked}
        onChange={(next) => void actions.assign(task, next)}
      />
      <PrioritySelect task={task} locked={locked} actions={actions} />
      <DueField
        due={due}
        locked={locked}
        onChange={(next) => actions.edit(task, { due: next })}
      />
    </div>
  );
}

type SelectProps = Readonly<{
  task: Task;
  locked: boolean;
  actions: TaskActions;
}>;

function StatusSelect({ task, locked, actions }: SelectProps) {
  return (
    <Select
      label="Status"
      variant="field"
      value={task.content.status}
      disabled={locked}
      groups={[{ label: "", options: STATUS_OPTIONS }]}
      onValueChange={(value) => {
        const next = TASK_STATUSES.find((item) => item === value);
        if (next) void actions.move(task, next);
      }}
    />
  );
}

function PrioritySelect({ task, locked, actions }: SelectProps) {
  return (
    <Select
      label="Priority"
      variant="field"
      value={task.content.priority}
      disabled={locked}
      groups={[{ label: "", options: PRIORITY_OPTIONS }]}
      onValueChange={(value) => {
        const priority = TASK_PRIORITIES.find((item) => item === value);
        if (priority) void actions.edit(task, { priority });
      }}
    />
  );
}

/** Saved when the field is left, not on each typed digit. */
function DueField({
  due,
  locked,
  onChange,
}: {
  due: string | undefined;
  locked: boolean;
  onChange(due: string | null): Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string>();
  const commit = async (incomplete: boolean): Promise<void> => {
    if (draft === undefined) return;
    if (!incomplete && draft !== (due ?? "")) await onChange(draft || null);
    setDraft(undefined);
  };
  return (
    <Field label="Due date">
      <div className={styles.row}>
        <Input
          type="date"
          value={draft ?? due ?? ""}
          disabled={locked}
          onValueChange={setDraft}
          onBlur={(event) =>
            void commit(event.currentTarget.validity.badInput === true)
          }
        />
        {due && (
          <Button
            size="xs"
            variant="ghost"
            disabled={locked}
            onClick={() => void onChange(null)}
          >
            Clear
          </Button>
        )}
      </div>
    </Field>
  );
}
