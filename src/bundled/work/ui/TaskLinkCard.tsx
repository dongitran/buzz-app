import { useEffect } from "react";
import type { LinkPreviewProps } from "../../../features/conversation/contracts";
import { SmallCard } from "../../../features/messages/SmallCard";
import { ListChecksIcon } from "../../../shared/design-system/icons/index";
import type { BadgeTone } from "../../../shared/design-system/ui/Badge";
import { Button } from "../../../shared/design-system/ui/Button";
import type { WatchedRead, WorkController } from "../data/controller";
import type { TaskStatus } from "../model/types";
import { dueLabel, localDay, PRIORITY_LABELS, STATUS_LABELS } from "./format";
import { useNow, useTaskRead } from "./hooks";
import { usePeople } from "./people";

const TONES: Partial<Record<TaskStatus, BadgeTone>> = {
  blocked: "warning",
  done: "success",
};

/** What the card says for the task as read so far. */
function cardText(read: WatchedRead | undefined, who: string, today: string) {
  if (!read) return { title: "Task" };
  if (read.state === "failed")
    return { title: "Task", caption: "Couldn't load it" };
  if (read.state !== "live")
    return { title: "Deleted task", caption: "Open it to restore it" };
  const { title } = read.task;
  const { status, priority, due } = read.task.content;
  const caption = [
    who,
    priority === "none" ? undefined : PRIORITY_LABELS[priority],
    due && `Due ${dueLabel(due, today)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    title,
    caption,
    status: STATUS_LABELS[status],
    statusTone: TONES[status],
  };
}

export function TaskLinkCard({
  controller,
  channelId,
  taskId,
  url,
  open,
  report,
}: Pick<LinkPreviewProps, "url" | "open" | "report"> & {
  controller: WorkController;
  channelId: string;
  taskId: string;
}) {
  const { read } = useTaskRead(controller, channelId, taskId);
  const found = read?.state === "missing" ? "empty" : "found";
  const content = read ? found : "loading";
  useEffect(() => report?.(content), [report, content]);
  const now = useNow();
  const assignee =
    read?.state === "live" ? read.task.content.assignee : undefined;
  const people = usePeople(assignee ? [assignee.pubkey] : []);
  if (read?.state === "missing") return null;
  const who = assignee ? people.name(assignee.pubkey) : "Unassigned";
  const text = cardText(read, who, localDay(now));
  return (
    <SmallCard
      url={url}
      open={open}
      loading={!read}
      icon={<ListChecksIcon size={20} aria-hidden="true" />}
      title={text.title}
      caption={text.caption}
      status={text.status}
      statusTone={text.statusTone}
      action={
        <Button size="sm" onClick={() => void open()}>
          Open
        </Button>
      }
    />
  );
}
