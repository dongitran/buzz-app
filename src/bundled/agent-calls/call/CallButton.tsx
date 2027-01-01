/** `Call {agent}` in the header of a channel where the person can call one. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { callTarget, usePlace } from "../../../features/agent-calls/contracts";
import type { ChannelLauncherProps } from "../../../features/panels/service";
import { splitPartition } from "../../../features/relay/partition";
import { PhoneIcon } from "../../../shared/design-system/icons";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import type { FocusBack } from "./focus";
import type { PlaceBook } from "./places";
import type { Calls } from "./service";
import { isHere, isOn } from "./state";
import { useRest } from "./useRest";

export function CallButton({
  calls,
  places,
  focusBack,
  context,
  pressed,
  available,
  toggle,
}: ChannelLauncherProps & {
  calls: Calls;
  places: PlaceBook;
  focusBack: FocusBack;
}) {
  const relay = splitPartition(context.scope)?.communityOrigin;
  const { channelId, channelName, viewer } = context;
  const place = usePlace(relay, channelId);
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const rest = useRest(place?.rests_until);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => places.look(relay, channelId), [places, relay, channelId]);
  const shown = !!place;
  useEffect(() => {
    if (shown) return focusBack.offer(channelId, button);
  }, [focusBack, channelId, shown]);
  if (!place || !relay) return null;
  const here = isOn(state) && isHere(state, relay, channelId);
  const label = rest
    ? `${place.agent.name} ${rest}`
    : `Call ${place.agent.name}`;
  const press = () => {
    if (!available()) return;
    // Joining comes first: the browser ties the sound to this click.
    if (!here && !rest)
      calls.join({
        viewer,
        relay,
        channelId,
        channelName,
        agent: place.agent,
      });
    if (here || !pressed) toggle(callTarget(channelId));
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
