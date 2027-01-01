import { useEffect } from "react";
import type { LinkPreviewProps } from "../../../features/conversation/contracts";
import { SmallCard } from "../../../features/messages/SmallCard";
import { ListChecksIcon } from "../../../shared/design-system/icons/index";
import type { BadgeTone } from "../../../shared/design-system/ui/Badge";
import { Button } from "../../../shared/design-system/ui/Button";
import type { WorkController } from "../data/controller";
import type { Task, TaskStatus } from "../model/types";
import { dueLabel, localDay, PRIORITY_LABELS, STATUS_LABELS } from "./format";
import { useNow, useTaskRead } from "./hooks";
import { usePeople } from "./people";

const TONES: Partial<Record<TaskStatus, BadgeTone>> = {
  blocked: "warning",
  done: "success",
};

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
  const read = useTaskRead(controller, channelId, taskId);
  const content = !read
    ? "loading"
    : read.state === "missing"
      ? "empty"
      : "found";
  useEffect(() => report?.(content), [report, content]);
  const task = read?.state === "live" ? read.task : undefined;
  const now = useNow();
  const assignee = task?.content.assignee;
  const people = usePeople(assignee ? [assignee.pubkey] : []);
  if (read?.state === "missing") return null;
  const who = assignee ? people.name(assignee.pubkey) : "Unassigned";
  return (
    <SmallCard
      url={url}
      open={open}
      loading={!read}
      icon={<ListChecksIcon size={20} aria-hidden="true" />}
      title={task?.title ?? (read ? "Deleted task" : "Task")}
      caption={
        task
          ? caption(task, who, localDay(now))
          : read && "Open it to restore it"
      }
      status={task && STATUS_LABELS[task.content.status]}
      statusTone={task && TONES[task.content.status]}
      action={
        <Button size="sm" onClick={() => void open()}>
          Open
        </Button>
      }
    />
  );
}

function caption(task: Task, who: string, today: string): string {
  const { priority, due } = task.content;
  return [
    who,
    priority === "none" ? undefined : PRIORITY_LABELS[priority],
    due && `Due ${dueLabel(due, today)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
