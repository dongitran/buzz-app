import { useState } from "react";
import { Select } from "../../../shared/design-system/ui/Select";
import type { ChannelOption } from "../data/controller";
import type { WorkLink } from "../model/link";
import type { Task } from "../model/types";
import styles from "./Work.module.css";

const ALL = "all";
const WHO = ["all", "mine", "unassigned", "agents"] as const;
const WHO_LABELS = {
  all: "Everyone",
  mine: "Assigned to me",
  unassigned: "Unassigned",
  agents: "Agents",
} as const;

export type Filter = Readonly<{
  /** A channel id, or "all". */
  channel: string;
  who: (typeof WHO)[number];
}>;

/** A link to a channel narrows the board; opening a task leaves it alone. */
export function useFilter(route: WorkLink) {
  const linked = route.taskId ? undefined : route.channelId;
  const [filter, setFilter] = useState<Filter>({
    channel: linked ?? ALL,
    who: "all",
  });
  const [seen, setSeen] = useState(linked);
  if (linked !== seen) {
    setSeen(linked);
    if (linked) setFilter((held) => ({ ...held, channel: linked }));
  }
  return [filter, setFilter] as const;
}

function matchesWho(task: Task, who: Filter["who"], viewer: string): boolean {
  const { assignee } = task.content;
  if (who === "mine") return assignee?.pubkey === viewer;
  if (who === "unassigned") return !assignee;
  return who !== "agents" || !!assignee?.agent;
}

export function filterTasks(
  tasks: readonly Task[],
  { channel, who }: Filter,
  viewer: string,
): readonly Task[] {
  return tasks.filter(
    (task) =>
      (channel === ALL || task.channelId === channel) &&
      matchesWho(task, who, viewer),
  );
}

/** The channel the board is narrowed to, if it is. */
export const filteredChannel = (filter: Filter) =>
  filter.channel === ALL ? undefined : filter.channel;

export function WorkFilters({
  channels,
  filter,
  onChange,
}: {
  channels: readonly ChannelOption[];
  filter: Filter;
  onChange(filter: Filter): void;
}) {
  const channelOptions = [
    { value: ALL, label: "All channels" },
    ...channels.map(({ id, name }) => ({ value: id, label: `#${name}` })),
  ];
  return (
    <div className={styles.toolbar}>
      <Select
        label="Channel"
        variant="compact"
        value={filter.channel}
        groups={[{ label: "", options: channelOptions }]}
        onValueChange={(channel) => onChange({ ...filter, channel })}
      />
      <Select
        label="Assignee"
        variant="compact"
        value={filter.who}
        groups={[
          {
            label: "",
            options: WHO.map((value) => ({ value, label: WHO_LABELS[value] })),
          },
        ]}
        onValueChange={(value) => {
          const who = WHO.find((item) => item === value);
          if (who) onChange({ ...filter, who });
        }}
      />
    </div>
  );
}
