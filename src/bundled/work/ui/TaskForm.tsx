import { useRef, useState } from "react";
import { Button } from "../../../shared/design-system/ui/Button";
import { Dialog } from "../../../shared/design-system/ui/Dialog";
import { useToastNotification } from "../../../shared/design-system/ui/Toast";
import type { ChannelOption, WorkController } from "../data/controller";
import type { NewTask } from "../model/types";
import { titleError } from "./format";
import { type FormDraft, TaskFormFields } from "./TaskFormFields";

export type FormInitial = Readonly<{
  channelId?: string | undefined;
  title?: string | undefined;
  description?: string | undefined;
  /** The message the task is made from; it keeps that message's channel. */
  source?: NewTask["source"];
}>;

function newTask(draft: FormDraft, source: NewTask["source"]): NewTask {
  const { due, title, ...rest } = draft;
  return {
    ...rest,
    title: title.trim(),
    ...(due && { due }),
    ...(source && { source }),
  };
}

function firstDraft(
  initial: FormInitial,
  channels: readonly ChannelOption[] | undefined,
): FormDraft {
  const only = channels?.length === 1 ? channels[0]?.id : undefined;
  return {
    channelId: initial.channelId ?? only ?? "",
    title: initial.title ?? "",
    description: initial.description ?? "",
    status: "todo",
    priority: "none",
    due: "",
  };
}

/** Creates the task, opening the one its thread already has instead. */
function useCreate(
  controller: WorkController,
  source: NewTask["source"],
  onCreated: (channelId: string, taskId: string) => void,
) {
  const notify = useToastNotification();
  const [saving, setSaving] = useState(false);
  const create = async (draft: FormDraft): Promise<void> => {
    setSaving(true);
    try {
      const result = await controller.create(newTask(draft, source));
      if (result.ok) {
        if (result.warning === "notSent")
          notify("Created, but the message didn't go out.", "error");
        onCreated(result.task.channelId, result.task.id);
      } else if (result.reason === "exists")
        onCreated(draft.channelId, result.taskId);
      else notify(result.message, "error");
    } catch {
      notify("That didn't work. Try again.", "error");
    } finally {
      setSaving(false);
    }
  };
  return { saving, create };
}

/** Where the form starts: the channel when there is a choice, else the title. */
function useFirstField(channelChosen: boolean) {
  const fields = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLInputElement>(null);
  // The channel's select takes no ref; it is the first of the form's.
  const first = () =>
    (channelChosen
      ? title.current
      : fields.current?.querySelector<HTMLElement>('[role="combobox"]')) ??
    true;
  return { fields, title, first };
}

export function TaskForm({
  controller,
  viewer,
  channels,
  initial,
  onClose,
  onCreated,
}: {
  controller: WorkController;
  viewer: string;
  /** Writable channels to choose from; none for a task from a message. */
  channels?: readonly ChannelOption[] | undefined;
  initial: FormInitial;
  onClose(): void;
  /** Also called with the task a thread already has. */
  onCreated(channelId: string, taskId: string): void;
}) {
  const [draft, setDraft] = useState(() => firstDraft(initial, channels));
  const { saving, create } = useCreate(controller, initial.source, onCreated);
  const focus = useFirstField(!!draft.channelId);
  return (
    <Dialog
      open
      title="New task"
      preventClose={saving}
      dismissOnOutsideClick={false}
      onOpenChange={(open) => !open && onClose()}
      initialFocus={focus.first}
      actions={
        <FormActions
          saving={saving}
          ready={!!draft.channelId && !titleError(draft.title)}
          onCancel={onClose}
          onCreate={() => void create(draft)}
        />
      }
    >
      <TaskFormFields
        fieldsRef={focus.fields}
        titleRef={focus.title}
        controller={controller}
        viewer={viewer}
        channels={channels}
        draft={draft}
        update={(next) => setDraft((held) => ({ ...held, ...next }))}
      />
    </Dialog>
  );
}

function FormActions({
  saving,
  ready,
  onCancel,
  onCreate,
}: {
  saving: boolean;
  /** The draft has a channel and a title that can be kept. */
  ready: boolean;
  onCancel(): void;
  onCreate(): void;
}) {
  return (
    <>
      <Button disabled={saving} onClick={onCancel}>
        Cancel
      </Button>
      <Button
        variant="prominent"
        loading={saving}
        disabled={!ready}
        onClick={onCreate}
      >
        Create task
      </Button>
    </>
  );
}
