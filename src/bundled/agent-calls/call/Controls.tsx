/** The buttons of a call, in one row that is always in reach. */
import { type ReactNode, type Ref, useEffect, useRef } from "react";
import {
  HandStopIcon,
  MicrophoneIcon,
  MicrophoneSlashIcon,
  PhoneDisconnectIcon,
  SpeakerHighIcon,
  SpeakerSlashIcon,
} from "../../../shared/design-system/icons";
import { IconButton } from "../../../shared/design-system/ui/IconButton";
import styles from "./Call.module.css";
import type { Calls } from "./service";
import { atWork, type CallState } from "./state";

/** A round button with a word under it. The word is for the eye; the button
 * has its own name, which says whom it silences. */
function Control({
  word,
  circle,
  mic,
  apart,
  children,
}: {
  word: string;
  circle?: Ref<HTMLSpanElement>;
  /** This one is the microphone's: a ring around it grows with the voice. */
  mic?: "on" | "off";
  apart?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.control} data-apart={apart || undefined}>
      <span className={styles.circle} ref={circle} data-mic={mic}>
        {children}
      </span>
      <span className="text-caption" aria-hidden="true">
        {word}
      </span>
    </div>
  );
}

/** A button that cannot be pressed yet stays where it is and can still be
 * reached, so that nothing moves when that changes. */
const round = (off: boolean) =>
  ({
    size: "large",
    shape: "round",
    variant: "subtle",
    disabled: off,
    focusableWhenDisabled: true,
  }) as const;

/** Sets the level on the element itself, about 30 times a second: nothing
 * renders for it. */
function useLevel(calls: Calls) {
  const circle = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      calls.onLevel((level) =>
        circle.current?.style.setProperty("--level", String(level)),
      ),
    [calls],
  );
  return circle;
}

export function Controls({
  calls,
  state,
  muteRef,
  onLeave,
}: {
  calls: Calls;
  state: CallState;
  muteRef: Ref<HTMLButtonElement>;
  onLeave(): void;
}) {
  const agent = state.where?.agent.name ?? "the agent";
  const off = state.phase !== "live";
  const circle = useLevel(calls);
  const Microphone = state.muted ? MicrophoneSlashIcon : MicrophoneIcon;
  const Speaker = state.silenced ? SpeakerHighIcon : SpeakerSlashIcon;
  return (
    <div className={styles.controls}>
      <Control
        word={state.muted ? "Unmute" : "Mute"}
        circle={circle}
        mic={state.muted ? "off" : "on"}
      >
        <IconButton
          {...round(false)}
          ref={muteRef}
          aria-label={state.muted ? "Unmute" : "Mute"}
          icon={<Microphone size={22} aria-hidden="true" />}
          onClick={() => void calls.toggleMute()}
        />
      </Control>
      <Control word="Interrupt">
        <IconButton
          {...round(off || !atWork(state))}
          aria-label="Interrupt"
          icon={<HandStopIcon size={22} aria-hidden="true" />}
          onClick={() => void calls.interrupt()}
        />
      </Control>
      <Control word={state.silenced ? "Let speak" : "Silence"}>
        <IconButton
          {...round(off)}
          aria-label={
            state.silenced ? `Let ${agent} speak` : `Silence ${agent}`
          }
          icon={<Speaker size={22} aria-hidden="true" />}
          onClick={() => void calls.toggleSilence()}
        />
      </Control>
      <Control word="Leave" apart>
        <IconButton
          size="large"
          shape="round"
          variant="destructive"
          aria-label="Leave"
          icon={<PhoneDisconnectIcon size={22} aria-hidden="true" />}
          onClick={onLeave}
        />
      </Control>
    </div>
  );
}
