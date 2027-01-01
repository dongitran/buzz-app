import {
  Select,
  type SelectGroup,
} from "../../../shared/design-system/ui/Select";
import type { Assignable } from "../data/controller";
import type { Assignee } from "../model/types";
import { usePeople } from "./people";

/** Pubkeys are hex, so this can't be one. */
const NOBODY = "nobody";

/** The channel's members who can take the task, people then agents. */
export function AssigneePicker({
  assignees,
  failed,
  value,
  viewer,
  disabled = false,
  onChange,
}: {
  assignees: readonly Assignable[] | undefined;
  failed: boolean;
  value: Assignee | undefined;
  viewer: string;
  disabled?: boolean;
  onChange(assignee: Assignee | undefined): void;
}) {
  const people = usePeople(value ? [value.pubkey] : []);
  const members = assignees ?? [];
  const gone =
    value && !members.some((item) => item.pubkey === value.pubkey)
      ? {
          value: value.pubkey,
          label: people.name(value.pubkey),
          description: assignees ? "Not in this channel" : undefined,
        }
      : undefined;
  const select = (pubkey: string) => {
    if (pubkey === NOBODY) return onChange(undefined);
    const member = members.find((item) => item.pubkey === pubkey);
    if (member) onChange({ pubkey, agent: member.agent });
  };
  return (
    <Select
      label="Assignee"
      variant="field"
      value={value?.pubkey ?? NOBODY}
      groups={[unlisted(gone), ...groupsOf(members, viewer)]}
      onValueChange={select}
      disabled={disabled}
      description={
        failed
          ? "Members couldn't be loaded."
          : "Only members of the channel can take a task. Add an agent to the channel first."
      }
    />
  );
}

/** "Unassigned", and the assignee who left the channel if there is one. */
function unlisted(
  gone: SelectGroup["options"][number] | undefined,
): SelectGroup {
  const nobody = { value: NOBODY, label: "Unassigned" };
  return { label: "", options: gone ? [nobody, gone] : [nobody] };
}

function groupsOf(
  members: readonly Assignable[],
  viewer: string,
): SelectGroup[] {
  const option = ({ pubkey, name, agent, ownerPubkey }: Assignable) => ({
    value: pubkey,
    label: name,
    description:
      agent && ownerPubkey && ownerPubkey !== viewer
        ? "May only take requests from its owner"
        : undefined,
  });
  return [
    {
      label: "People",
      options: members.filter((item) => !item.agent).map(option),
    },
    {
      label: "Agents",
      options: members.filter((item) => item.agent).map(option),
    },
  ].filter((group) => group.options.length);
}
