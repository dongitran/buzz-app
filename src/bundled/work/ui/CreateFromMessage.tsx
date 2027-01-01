import { useEffect, useRef, useState } from "react";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { useToastNotification } from "../../../shared/design-system/ui/Toast";
import type { WorkController } from "../data/controller";
import { DESCRIPTION_MAX_CHARS } from "../model/types";
import { clip, titleFrom } from "./format";
import { TaskForm } from "./TaskForm";

type Props = Readonly<{
  controller: WorkController;
  viewer: string;
  message: ChannelMessage;
  close(): void;
  onOpenTask(channelId: string, taskId: string): void;
}>;

/**
 * True once the thread is known to have no task. The task it has is opened
 * instead, and the action closed.
 */
function useNoTask(
  { controller, message, close, onOpenTask }: Props,
  root: string,
): boolean {
  const notify = useToastNotification();
  const [missing, setMissing] = useState(false);
  // The host may hand new callbacks on each render: act once.
  const latest = useRef({ close, onOpenTask, notify });
  latest.current = { close, onOpenTask, notify };
  useEffect(() => {
    let live = true;
    controller.findByRoot(message.channelId, root).then(
      (read) => {
        if (!live) return;
        if (read.state === "missing") return setMissing(true);
        const taskId = read.state === "live" ? read.task.id : read.id;
        latest.current.onOpenTask(message.channelId, taskId);
        latest.current.close();
      },
      () => {
        if (!live) return;
        latest.current.notify("Couldn't check this thread.", "error");
        latest.current.close();
      },
    );
    return () => {
      live = false;
    };
  }, [controller, message.channelId, root]);
  return missing;
}

/** Opens the thread's task, or else a form filled in from the message. */
export function CreateFromMessage(props: Props) {
  const { controller, viewer, message, close, onOpenTask } = props;
  const root = message.threadRootId ?? message.id;
  if (!useNoTask(props, root)) return null;
  return (
    <TaskForm
      controller={controller}
      viewer={viewer}
      initial={{
        channelId: message.channelId,
        title: titleFrom(message.content),
        description: clip(message.content, DESCRIPTION_MAX_CHARS),
        source: { messageId: message.id, threadRootId: root },
      }}
      onClose={close}
      onCreated={(channelId, taskId) => {
        onOpenTask(channelId, taskId);
        close();
      }}
    />
  );
}
