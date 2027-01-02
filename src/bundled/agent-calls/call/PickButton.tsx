/** A button of the window that opens the same list as the channel's header. */
import { useState } from "react";
import type { Place } from "../../../features/agent-calls/contracts";
import type { RelaySession } from "../../../features/relay/session";
import { Button } from "../../../shared/design-system/ui/Button";
import { AgentPicker } from "./AgentPicker";
import type { PlaceBook } from "./places";
import type { Calls } from "./service";

export function PickButton({
  label,
  session,
  viewer,
  channelId,
  places,
  calls,
  book,
  onPick,
}: {
  label: string;
  session: RelaySession;
  viewer: string;
  channelId: string;
  places: readonly Place[];
  calls: Calls;
  book: PlaceBook;
  onPick(place: Place): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <AgentPicker
      open={open}
      onOpenChange={(next) => {
        if (next) book.refresh();
        setOpen(next);
      }}
      session={session}
      viewer={viewer}
      channelId={channelId}
      places={places}
      calls={calls}
      onPick={(place) => {
        setOpen(false);
        onPick(place);
      }}
      trigger={<Button variant="subtle">{label}</Button>}
    />
  );
}
