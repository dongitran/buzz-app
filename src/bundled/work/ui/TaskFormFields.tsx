import type { Ref } from "react";
import { Field } from "../../../shared/design-system/ui/Field";
import { Input } from "../../../shared/design-system/ui/Input";
import { Select } from "../../../shared/design-system/ui/Select";
import { Textarea } from "../../../shared/design-system/ui/Textarea";
import type { ChannelOption, WorkController } from "../data/controller";
import {
  type Assignee,
  DESCRIPTION_MAX_CHARS,
  TASK_PRIORITIES,
  type TaskPriority,
  TITLE_MAX_CHARS,
} from "../model/types";
import { AssigneePicker } from "./AssigneePicker";
import { PRIORITY_OPTIONS, STATUS_LABELS, titleError } from "./format";
import { useAssignees } from "./hooks";
import styles from "./Work.module.css";

export type FormDraft = Readonly<{
  channelId: string;
  title: string;
  description: string;
  status: "todo" | "backlog";
  priority: TaskPriority;
  /** Empty when there is no due date. */
  due: string;
  assignee?: Assignee | undefined;
}>;

type Props = Readonly<{
  controller: WorkController;
  viewer: string;
  channels?: readonly ChannelOption[] | undefined;
  draft: FormDraft;
  update(next: Partial<FormDraft>): void;
}>;

export function TaskFormFields({
  controller,
  viewer,
  channels,
  draft,
  update,
  fieldsRef,
  titleRef,
}: Props & {
  fieldsRef: Ref<HTMLDivElement>;
  titleRef: Ref<HTMLInputElement>;
}) {
  const assignees = useAssignees(controller, draft.channelId || undefined);
  return (
    <div className={styles.stack} ref={fieldsRef}>
      {channels && (
        <Select
          label="Channel"
          variant="field"
          placeholder="Choose a channel"
          value={draft.channelId}
          groups={[
            {
              label: "",
              options: channels.map(({ id, name }) => ({
                value: id,
                label: `#${name}`,
              })),
            },
          ]}
          onValueChange={(channelId) =>
            update({ channelId, assignee: undefined })
          }
        />
      )}
      <TextFields draft={draft} update={update} titleRef={titleRef} />
      <PlanFields draft={draft} update={update} />
      <AssigneePicker
        assignees={assignees.list}
        failed={assignees.failed}
        value={draft.assignee}
        viewer={viewer}
        onChange={(assignee) => update({ assignee })}
      />
      {draft.assignee?.agent && (
        <p className="text-caption text-subtle">
          {draft.status === "backlog"
            ? "Parked in Backlog, not sent."
            : "The agent gets the request when you create the task."}
        </p>
      )}
    </div>
  );
}

function TextFields({
  draft,
  update,
  titleRef,
}: Pick<Props, "draft" | "update"> & { titleRef: Ref<HTMLInputElement> }) {
  return (
    <>
      <Field label="Title" error={draft.title && titleError(draft.title)}>
        <Input
          ref={titleRef}
          value={draft.title}
          maxLength={TITLE_MAX_CHARS}
          onValueChange={(title) => update({ title })}
        />
      </Field>
      <Field
        label="Description"
        description="Visible to everyone in this channel."
        optional
      >
        <Textarea
          value={draft.description}
          maxLength={DESCRIPTION_MAX_CHARS}
          onChange={(event) => update({ description: event.target.value })}
        />
      </Field>
    </>
  );
}

const NEW_STATUSES = (["todo", "backlog"] as const).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

function PlanFields({ draft, update }: Pick<Props, "draft" | "update">) {
  return (
    <>
      <Select
        label="Status"
        variant="field"
        value={draft.status}
        groups={[{ label: "", options: NEW_STATUSES }]}
        onValueChange={(value) =>
          update({ status: value === "backlog" ? "backlog" : "todo" })
        }
      />
      <Select
        label="Priority"
        variant="field"
        value={draft.priority}
        groups={[{ label: "", options: PRIORITY_OPTIONS }]}
        onValueChange={(value) => {
          const priority = TASK_PRIORITIES.find((item) => item === value);
          if (priority) update({ priority });
        }}
      />
      <Field label="Due date" optional>
        <Input
          type="date"
          value={draft.due}
          onValueChange={(due) => update({ due })}
        />
      </Field>
    </>
  );
}
