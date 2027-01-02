/** `Call an agent`: a button and the list that it opens. Nobody is called
 * before having been picked in it. */
import { type ReactElement, useRef, useSyncExternalStore } from "react";
import type { Place } from "../../../features/agent-calls/contracts";
import type { RelaySession } from "../../../features/relay/session";
import {
  PopoverPopup,
  PopoverRoot,
  PopoverTitle,
  PopoverTrigger,
} from "../../../shared/design-system/ui/Popover";
import { AgentList } from "./AgentList";
import styles from "./AgentList.module.css";
import { rowsIn } from "./rowKeys";
import type { Calls } from "./service";
import { isOn } from "./state";
import { useAgentRows } from "./useAgentRows";
import { elsewhereWords } from "./words";

type Listed = Readonly<{
  session: RelaySession;
  viewer: string;
  channelId: string;
  places: readonly Place[];
  calls: Calls;
  onPick(place: Place): void;
}>;

type Props = Listed &
  Readonly<{
    trigger: ReactElement;
    open: boolean;
    onOpenChange(open: boolean): void;
    align?: "start" | "end";
  }>;

export function AgentPicker(props: Props) {
  const { trigger, open, onOpenChange, align = "start", ...listed } = props;
  const popup = useRef<HTMLDivElement>(null);
  return (
    <PopoverRoot open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverPopup
        ref={popup}
        size="wide"
        padding="list"
        align={align}
        // The first agent that can be called, so that Enter calls it.
        initialFocus={() => rowsIn(popup.current)[0] ?? true}
      >
        <div className={styles.head}>
          <PopoverTitle>Call an agent</PopoverTitle>
        </div>
        <Agents {...listed} />
      </PopoverPopup>
    </PopoverRoot>
  );
}

/** Reads about the agents only while the list is open. */
function Agents(props: Listed) {
  const { session, viewer, channelId, places, calls, onPick } = props;
  const agents = useAgentRows(session, places, viewer, channelId);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const other = isOn(state) ? state.where : undefined;
  return (
    <AgentList
      agents={agents}
      note={other && elsewhereWords(other.agent.name, other.channelName)}
      onPick={(row) => onPick(row.place)}
    />
  );
}
