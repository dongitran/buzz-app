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

/** What is being typed, over the task as it is now. */
function useTextDraft(task: Task) {
  const [draft, setDraft] = useState<Draft>();
  const patch = draft && changesOf(draft);
  // An unchanged draft of an older version follows the task again.
  const edit =
    draft && (patch || draft.base.eventId === task.eventId) ? draft : undefined;
  const { title, description } = edit ?? {
    title: task.title,
    description: task.content.description,
  };
  return {
    edit,
    patch,
    title,
    description,
    clash: edit && patch ? clashes(edit, task, patch) : undefined,
    change: (next: Partial<Draft>) =>
      setDraft({ base: edit?.base ?? task, title, description, ...next }),
    discard: () => setDraft(undefined),
  };
}

type Text = ReturnType<typeof useTextDraft>;

export function TaskText({
  task,
  locked,
  actions,
}: {
  task: Task;
  locked: boolean;
  actions: TaskActions;
}) {
  const text = useTextDraft(task);
  const error = text.edit && titleError(text.title);
  const clashed = !!(text.clash?.title || text.clash?.description);
  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const { edit, patch } = text;
    if (!edit || !patch || error) return;
    // With their version on screen, saving against it is a choice to replace it.
    const base = clashed ? task : edit.base;
    if (await actions.edit(base, patch)) text.discard();
  };
  return (
    <form className={styles.stack} onSubmit={(event) => void save(event)}>
      <Fields task={task} text={text} error={error} locked={locked} />
      {text.patch && (
        <div className={styles.row}>
          <Button
            type="submit"
            size="sm"
            variant="prominent"
            disabled={locked || !!error}
          >
            {clashed ? "Replace theirs" : "Save changes"}
          </Button>
          <Button size="sm" variant="ghost" onClick={text.discard}>
            Discard
          </Button>
        </div>
      )}
    </form>
  );
}

function Fields({
  task,
  text,
  error,
  locked,
}: {
  task: Task;
  text: Text;
  error: string | undefined;
  locked: boolean;
}) {
  return (
    <>
      <Field label="Title" error={error}>
        <Input
          value={text.title}
          maxLength={TITLE_MAX_CHARS}
          disabled={locked}
          onValueChange={(title) => text.change({ title })}
        />
      </Field>
      {text.clash?.title && <Theirs what="title" value={task.title} />}
      <Field
        label="Description"
        description="Visible to everyone in this channel. Edit the task, not the message it sends."
      >
        <Textarea
          value={text.description}
          maxLength={DESCRIPTION_MAX_CHARS}
          disabled={locked}
          onChange={(event) => text.change({ description: event.target.value })}
        />
      </Field>
      {text.clash?.description && (
        <Theirs what="description" value={task.content.description} />
      )}
    </>
  );
}

function Theirs({ what, value }: { what: string; value: string }) {
  return (
    <p className={`${styles.sentText} text-caption`} role="status">
      Someone else changed the {what} to: {value || "nothing"}
    </p>
  );
}
