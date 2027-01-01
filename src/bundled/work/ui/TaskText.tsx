import { type FormEvent, useState } from "react";
import { Button } from "../../../shared/design-system/ui/Button";
import { Field } from "../../../shared/design-system/ui/Field";
import { Input } from "../../../shared/design-system/ui/Input";
import { Textarea } from "../../../shared/design-system/ui/Textarea";
import {
  DESCRIPTION_MAX_CHARS,
  type Task,
  TITLE_MAX_CHARS,
  type TaskPatch,
} from "../model/types";
import type { TaskActions } from "./actions";
import { titleError } from "./format";
import styles from "./Work.module.css";

/** `base` is the task as it was when editing began, so a save merges right. */
type Draft = Readonly<{ base: Task; title: string; description: string }>;

function changesOf(draft: Draft): TaskPatch | undefined {
  const { base, description } = draft;
  const title = draft.title.trim();
  const patch = {
    title: title === base.title ? undefined : title,
    description:
      description === base.content.description ? undefined : description,
  };
  return patch.title === undefined && patch.description === undefined
    ? undefined
    : patch;
}

/** Which edited fields somebody else has changed too, since editing began. */
function clashes({ base }: Draft, task: Task, patch: TaskPatch) {
  const theirs = (mine: string | undefined, was: string, now: string) =>
    mine !== undefined && now !== was && now !== mine;
  return {
    title: theirs(patch.title, base.title, task.title),
    description: theirs(
      patch.description,
      base.content.description,
      task.content.description,
    ),
  };
}

export function TaskText({
  task,
  locked,
  actions,
}: {
  task: Task;
  locked: boolean;
  actions: TaskActions;
}) {
  const [draft, setDraft] = useState<Draft>();
  const patch = draft && changesOf(draft);
  // An unchanged draft of an older version follows the task again.
  const edit =
    draft && (patch || draft.base.eventId === task.eventId) ? draft : undefined;
  const title = edit?.title ?? task.title;
  const description = edit?.description ?? task.content.description;
  const change = (next: Partial<Draft>) =>
    setDraft({ base: edit?.base ?? task, title, description, ...next });
  const error = edit && titleError(title);
  const clash = edit && patch ? clashes(edit, task, patch) : undefined;
  const clashed = !!clash && (clash.title || clash.description);
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!edit || !patch || error) return;
    // With their version on screen, saving against it is a choice to replace it.
    const base = clashed ? task : edit.base;
    if (await actions.edit(base, patch)) setDraft(undefined);
  };
  return (
    <form className={styles.stack} onSubmit={(event) => void save(event)}>
      <Field label="Title" error={error}>
        <Input
          value={title}
          maxLength={TITLE_MAX_CHARS}
          disabled={locked}
          onValueChange={(value) => change({ title: value })}
        />
      </Field>
      {clash?.title && <Theirs what="title" value={task.title} />}
      <Field
        label="Description"
        description="Visible to everyone in this channel. Edit the task, not the message it sends."
      >
        <Textarea
          value={description}
          maxLength={DESCRIPTION_MAX_CHARS}
          disabled={locked}
          onChange={(event) => change({ description: event.target.value })}
        />
      </Field>
      {clash?.description && (
        <Theirs what="description" value={task.content.description} />
      )}
      {patch && (
        <div className={styles.row}>
          <Button
            type="submit"
            size="sm"
            variant="prominent"
            disabled={locked || !!error}
          >
            {clashed ? "Replace theirs" : "Save changes"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraft(undefined)}>
            Discard
          </Button>
        </div>
      )}
    </form>
  );
}

function Theirs({ what, value }: { what: string; value: string }) {
  return (
    <p className={`${styles.sentText} text-caption`} role="status">
      Someone else changed the {what} to: {value || "nothing"}
    </p>
  );
}
