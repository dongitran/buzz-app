import { useState } from "react";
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
  const notify = useToastNotification();
  const [draft, setDraft] = useState<FormDraft>(() => ({
    channelId:
      initial.channelId ??
      (channels?.length === 1 ? (channels[0]?.id ?? "") : ""),
    title: initial.title ?? "",
    description: initial.description ?? "",
    status: "todo",
    priority: "none",
    due: "",
  }));
  const [saving, setSaving] = useState(false);
  const create = async (): Promise<void> => {
    setSaving(true);
    try {
      const result = await controller.create(newTask(draft, initial.source));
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
  return (
    <Dialog
      open
      title="New task"
      preventClose={saving}
      dismissOnOutsideClick={false}
      onOpenChange={(open) => !open && onClose()}
      actions={
        <>
          <Button disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="prominent"
            loading={saving}
            disabled={!draft.channelId || !!titleError(draft.title)}
            onClick={() => void create()}
          >
            Create task
          </Button>
        </>
      }
    >
      <TaskFormFields
        controller={controller}
        viewer={viewer}
        channels={channels}
        draft={draft}
        update={(next) => setDraft((held) => ({ ...held, ...next }))}
      />
    </Dialog>
  );
}
