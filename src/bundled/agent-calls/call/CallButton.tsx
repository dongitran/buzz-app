/** `Call an agent` in the header of a channel where the person can call one. */
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  callTarget,
  type Place,
  usePlaces,
} from "../../../features/agent-calls/contracts";
import type { ChannelLauncherProps } from "../../../features/panels/service";
import { splitPartition } from "../../../features/relay/partition";
import { useProfiles, useRelayConnection } from "../../../features/relay/react";
import type { RelayData } from "../../../features/relay/service";
import { PhoneIcon } from "../../../shared/design-system/icons";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import { AgentPicker } from "./AgentPicker";
import { type FocusBack, useFocusTarget } from "./focus";
import type { PlaceBook } from "./places";
import type { Calls } from "./service";
import { isHere, isOn } from "./state";

type Props = ChannelLauncherProps & {
  calls: Calls;
  places: PlaceBook;
  relay: RelayData;
  focusBack: FocusBack;
};

const LABEL = "Call an agent";
/** While the button shows and hides the window, it opens no list. */
const NO_LIST = {
  "aria-haspopup": undefined,
  "aria-expanded": undefined,
  "aria-controls": undefined,
} as const;

/** The list that the button opens, and what a pick in it does. While a call of
 * the channel is on, there is no list. */
function useList(props: Props, origin: string | undefined, here: boolean) {
  const { calls, places, pressed } = props;
  const { channelId, channelName, viewer } = props.context;
  const [open, setOpen] = useState(false);
  return {
    open: open && !here,
    onOpenChange(next: boolean) {
      if (here) return;
      if (next) places.refresh();
      setOpen(next);
    },
    onPick({ agent }: Place) {
      if (!origin || !props.available()) return;
      // Joining comes first: the browser ties the sound to this click.
      calls.join({ viewer, relay: origin, channelId, channelName, agent });
      setOpen(false);
      if (!pressed) props.toggle(callTarget(channelId));
    },
  };
}

export function CallButton(props: Props) {
  const { calls, places, focusBack, context, pressed } = props;
  const origin = splitPartition(context.scope)?.communityOrigin;
  const { channelId, viewer } = context;
  const { session } = useRelayConnection(props.relay);
  const found = usePlaces(origin, channelId);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const here = isOn(state) && isHere(state, origin ?? "", channelId);
  const list = useList(props, origin, here);
  const button = useFocusTarget(focusBack, channelId, found.length > 0);
  useEffect(() => places.look(origin, channelId), [places, origin, channelId]);
  // Who owns them is checked before the list is opened, so that no row moves.
  useProfiles(
    session.profiles,
    found.map((place) => place.agent.pubkey),
  );
  if (!found.length) return null;
  return (
    <AgentPicker
      {...list}
      align="end"
      session={session}
      viewer={viewer}
      channelId={channelId}
      places={found}
      calls={calls}
      trigger={
        <IconButton
          ref={button}
          size="toolbar"
          variant="ghost"
          aria-label={LABEL}
          title={LABEL}
          icon={<PhoneIcon size={16} aria-hidden="true" />}
          {...(here && NO_LIST)}
          aria-pressed={here ? pressed : undefined}
          style={here ? { color: "var(--status-online)" } : undefined}
          onClick={() => {
            if (here && props.available()) props.toggle(callTarget(channelId));
          }}
        />
      }
    />
  );
}
