/** `Call {agent}` in the header of a channel where the person can call one. */
import { useEffect, useSyncExternalStore } from "react";
import { callTarget, usePlaces } from "../../../features/agent-calls/contracts";
import type { ChannelLauncherProps } from "../../../features/panels/service";
import { splitPartition } from "../../../features/relay/partition";
import { PhoneIcon } from "../../../shared/design-system/icons";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import { type FocusBack, useFocusTarget } from "./focus";
import type { PlaceBook } from "./places";
import type { Calls } from "./service";
import { isHere, isOn } from "./state";
import { useRest } from "./useRest";

type Props = ChannelLauncherProps & {
  calls: Calls;
  places: PlaceBook;
  focusBack: FocusBack;
};

export function CallButton(props: Props) {
  const { calls, places, focusBack, context, pressed } = props;
  const relay = splitPartition(context.scope)?.communityOrigin;
  const { channelId, channelName, viewer } = context;
  const [place] = usePlaces(relay, channelId);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const rest = useRest(place?.rests_until);
  const button = useFocusTarget(focusBack, channelId, !!place);
  useEffect(() => places.look(relay, channelId), [places, relay, channelId]);
  if (!place || !relay) return null;
  const here = isOn(state) && isHere(state, relay, channelId);
  const label = rest
    ? `${place.agent.name} ${rest}`
    : `Call ${place.agent.name}`;
  const press = () => {
    if (!props.available()) return;
    // Joining comes first: the browser ties the sound to this click.
    if (!here && !rest)
      calls.join({
        viewer,
        relay,
        channelId,
        channelName,
        agent: place.agent,
      });
    // While the agent rests there is no call to join, so a press only opens
    // and closes the window.
    if (here || rest || !pressed) props.toggle(callTarget(channelId));
  };
  return (
    <IconButton
      ref={button}
      size="toolbar"
      variant="ghost"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      icon={<PhoneIcon size={16} aria-hidden="true" />}
      style={here ? { color: "var(--status-online)" } : undefined}
      onClick={press}
    />
  );
}
