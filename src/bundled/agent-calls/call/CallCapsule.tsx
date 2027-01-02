/** The controls next to the search field, for as long as a call is on. */
import { useSyncExternalStore } from "react";
import {
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneDisconnectIcon,
  PhoneIcon,
} from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import styles from "./Call.module.css";
import type { FocusBack } from "./focus";
import type { Calls } from "./service";
import { isOn, type Where } from "./state";

type Props = {
  calls: Calls;
  focusBack: FocusBack;
  show(where: Where): void;
};

export function CallCapsule({ calls, focusBack, show }: Props) {
  const state = useSyncExternalStore(calls.subscribe, calls.snapshot);
  const { where, muted } = state;
  if (!where || !isOn(state)) return null;
  const name = where.agent.name;
  const Microphone = muted ? MicrophoneSlashIcon : MicrophoneIcon;
  const leave = () => {
    calls.leave();
    focusBack.to(where.channelId);
  };
  return (
    <fieldset
      className={`${styles.capsule} glass-primary`}
      aria-label="Call controls"
    >
      <Button
        size="sm"
        variant="ghost"
        aria-label={`Show the call with ${name}`}
        onClick={() => show(where)}
      >
        <PhoneIcon size={16} aria-hidden="true" />
        <span className={styles.capsuleName}>{name}</span>
      </Button>
      {/* Mute works from the first moment of a call. */}
      {isOn(state) && (
        <IconButton
          size="toolbar"
          aria-label={muted ? "Unmute" : "Mute"}
          title={muted ? "Unmute" : "Mute"}
          icon={<Microphone size={16} aria-hidden="true" />}
          onClick={() => void calls.toggleMute()}
        />
      )}
      <IconButton
        size="toolbar"
        variant="destructive-quiet"
        aria-label="Leave"
        title="Leave"
        icon={<PhoneDisconnectIcon size={16} aria-hidden="true" />}
        onClick={leave}
      />
    </fieldset>
  );
}
