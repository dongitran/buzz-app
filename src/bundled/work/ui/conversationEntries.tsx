// What Work adds to conversations: link cards, thread chips and "Create task".
import { type ComponentProps, useEffect } from "react";
import type {
  ComposerAccessoryProps,
  LinkPreviewProps,
  MessageAction,
} from "../../../features/conversation/contracts";
import type { RelayData } from "../../../features/relay/service";
import { supportsWork, workController } from "../data/create";
import { parseWorkLink, workLink } from "../model/link";
import { CreateFromMessage } from "./CreateFromMessage";
import { type Hosted, openWork, useWork } from "./host";
import { PeopleSession } from "./people";
import { SummaryChip } from "./SummaryChip";
import { TaskLinkCard } from "./TaskLinkCard";

export function TaskLinkEntry({
  relay,
  url,
  open,
  report,
}: LinkPreviewProps & { relay: RelayData }) {
  const { connection, session, controller } = useWork(relay);
  const { channelId, taskId } = parseWorkLink(url) ?? {};
  const usable = !!controller && !!channelId && !!taskId;
  const empty = connection.status === "ready" && !usable;
  useEffect(() => {
    if (empty) report?.("empty");
  }, [empty, report]);
  if (!session || !controller || !channelId || !taskId) return null;
  return (
    <PeopleSession value={session}>
      <TaskLinkCard
        controller={controller}
        channelId={channelId}
        taskId={taskId}
        url={url}
        open={open}
        report={report}
      />
    </PeopleSession>
  );
}

export function SummaryChipEntry({
  session,
  channelId,
  message,
  open,
  canOpen,
}: ComposerAccessoryProps) {
  // Only a thread's first message carries its task.
  const reply = message?.threadRootId && message.threadRootId !== message.id;
  if (!message || reply || !supportsWork(session)) return null;
  return (
    <PeopleSession value={session}>
      <SummaryChip
        controller={workController(session)}
        channelId={channelId}
        rootId={message.id}
        open={open}
        canOpen={canOpen}
      />
    </PeopleSession>
  );
}

export function CreateTaskEntry({
  message,
  session,
  close,
  open,
  ...hosted
}: ComponentProps<MessageAction["component"]> & Hosted) {
  const openTask = (channelId: string, taskId: string) => {
    // The task panel beside the conversation, else the Work page.
    if (!open(workLink({ channelId, taskId })))
      openWork(hosted, { channelId, taskId });
  };
  return (
    <PeopleSession value={session}>
      <CreateFromMessage
        controller={workController(session)}
        viewer={session.viewer ?? ""}
        message={message}
        close={close}
        onOpenTask={openTask}
      />
    </PeopleSession>
  );
}
