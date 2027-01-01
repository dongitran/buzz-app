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
  fieldsRef: Ref<HTMLDivElement>;
  titleRef: Ref<HTMLInputElement>;
}>;

export function TaskFormFields({
  controller,
  viewer,
  channels,
  draft,
  update,
  fieldsRef,
  titleRef,
}: Props) {
  const assignees = useAssignees(controller, draft.channelId || undefined);
  return (
    <div className={styles.stack} ref={fieldsRef}>
      {channels && (
        <ChannelSelect
          channels={channels}
          value={draft.channelId}
          onChange={(channelId) => update({ channelId, assignee: undefined })}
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

function ChannelSelect({
  channels,
  value,
  onChange,
}: {
  channels: readonly ChannelOption[];
  value: string;
  onChange(channelId: string): void;
}) {
  const options = channels.map(({ id, name }) => ({
    value: id,
    label: `#${name}`,
  }));
  return (
    <Select
      label="Channel"
      variant="field"
      placeholder="Choose a channel"
      value={value}
      groups={[{ label: "", options }]}
      onValueChange={onChange}
    />
  );
}

function TextFields({
  draft,
  update,
  titleRef,
}: Pick<Props, "draft" | "update" | "titleRef">) {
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
