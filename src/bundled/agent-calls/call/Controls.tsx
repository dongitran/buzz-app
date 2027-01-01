import type { Ref } from "react";
import {
  HandStopIcon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneDisconnectIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
} from "../../../shared/design-system/icons";
import { Button } from "../../../shared/design-system/ui/Button";
import styles from "./Call.module.css";
import type { Calls } from "./service";
import type { CallState } from "./state";

/** Mute, interrupt and silence, once there is a call to do it to. */
function SoundControls({ calls, state }: { calls: Calls; state: CallState }) {
  const agent = state.where?.agent.name ?? "the agent";
  const Microphone = state.muted ? MicrophoneSlashIcon : MicrophoneIcon;
  const Speaker = state.silenced ? SpeakerHighIcon : SpeakerSlashIcon;
  return (
    <>
      <Button variant="subtle" onClick={() => void calls.toggleMute()}>
        <Microphone size={16} aria-hidden="true" />
        {state.muted ? "Unmute" : "Mute"}
      </Button>
      <Button variant="subtle" onClick={() => void calls.interrupt()}>
        <HandStopIcon size={16} aria-hidden="true" />
        Interrupt
      </Button>
      <Button variant="subtle" onClick={() => void calls.toggleSilence()}>
        <Speaker size={16} aria-hidden="true" />
        {state.silenced ? `Let ${agent} speak` : `Silence ${agent}`}
      </Button>
    </>
  );
}

export function Controls({
  calls,
  state,
  leaveRef,
  onLeave,
}: {
  calls: Calls;
  state: CallState;
  leaveRef: Ref<HTMLButtonElement>;
  onLeave(): void;
}) {
  return (
    <div className={styles.controls}>
      {state.phase === "live" && <SoundControls calls={calls} state={state} />}
      <Button ref={leaveRef} variant="destructive" onClick={onLeave}>
        <PhoneDisconnectIcon size={16} aria-hidden="true" />
        Leave
      </Button>
    </div>
  );
}
