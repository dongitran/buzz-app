import type { ComposerAccessoryProps } from "../../../features/conversation/contracts";
import { Button } from "../../../shared/design-system/ui/Button";
import type { WorkController } from "../data/controller";
import { workLink } from "../model/link";
import { STATUS_LABELS } from "./format";
import { useThreadTask } from "./hooks";
import { usePeople } from "./people";

/** The state of a thread's task beside its replies. */
export function SummaryChip({
  controller,
  channelId,
  rootId,
  open,
  canOpen,
}: Pick<ComposerAccessoryProps, "channelId" | "open" | "canOpen"> & {
  controller: WorkController;
  rootId: string;
}) {
  const task = useThreadTask(controller, channelId, rootId);
  const assignee = task?.content.assignee;
  const people = usePeople(assignee ? [assignee.pubkey] : []);
  if (!task) return null;
  const link = workLink({ channelId, taskId: task.id });
  const label = [
    STATUS_LABELS[task.content.status],
    assignee && people.name(assignee.pubkey),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Button
      size="xs"
      variant="outline-subtle"
      shape="capsule"
      aria-label={`Task: ${label}`}
      disabled={!canOpen(link)}
      onClick={() => open(link)}
    >
      {label}
    </Button>
  );
}
