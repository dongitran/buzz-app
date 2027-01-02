/** The person's microphone: what it keeps for the agent until the connection is
 * there, and what happens to it while a call goes on. */
import type { LocalAudioTrack, TrackEvent } from "livekit-client";

/** A connection that takes longer than this begins anew: the library ends a
 * recording after 10 s, and the service would then wait for one that never
 * comes. */
const KEPT_MS = 8_000;
/** The one form that the service can read; it takes anything else for sound as
 * it is, and plays a loud noise. */
const RECORDABLE = "audio/webm;codecs=opus";
/** The library loses the last slice of a recording when it ends it, so the
 * slices are short. */
const SLICE_MS = 20;

export type Held = Readonly<{
  muted: boolean;
  /** Another app or tab, or a phone call, holds the microphone. */
  taken: boolean;
  /** The track that is captured now: a new one after the device changed. */
  media: MediaStreamTrack;
}>;
export type Microphone = Readonly<{
  track: LocalAudioTrack;
  /** Starts keeping what is said. What was kept before is thrown away. */
  record(): void;
  /** How long the recording can still wait for a connection, in milliseconds;
   * 0 while nothing is kept. */
  keeps(): number;
  discard(): void;
  setMuted(muted: boolean): Promise<void>;
  /** Says now, and from then on, what has become of the microphone. */
  watch(changed: (held: Held) => void): void;
  stop(): void;
}>;

const recordable = (): boolean =>
  typeof MediaRecorder !== "undefined" &&
  MediaRecorder.isTypeSupported(RECORDABLE);

export function microphoneOf(
  track: LocalAudioTrack,
  events: typeof TrackEvent,
): Microphone {
  let since = 0;
  let media: MediaStreamTrack | undefined;
  let tell = () => {};
  const changes = () => tell();
  const replaced = () => {
    listen(track.mediaStreamTrack);
    tell();
  };
  const listen = (next: MediaStreamTrack | undefined) => {
    for (const event of ["mute", "unmute"] as const) {
      media?.removeEventListener(event, tell);
      next?.addEventListener(event, tell);
    }
    media = next;
  };
  return {
    track,
    record() {
      if (!recordable()) return;
      track.stopPreConnectBuffer();
      track.startPreConnectBuffer(SLICE_MS);
      since = Date.now();
    },
    keeps: () =>
      track.hasPreConnectBuffer ? Math.max(0, since + KEPT_MS - Date.now()) : 0,
    discard: () => track.stopPreConnectBuffer(),
    async setMuted(muted) {
      await (muted ? track.mute() : track.unmute());
    },
    watch(changed) {
      tell = () => {
        const now = track.mediaStreamTrack;
        changed({ muted: track.isMuted, taken: now.muted, media: now });
      };
      listen(track.mediaStreamTrack);
      track
        .on(events.Muted, changes)
        .on(events.Unmuted, changes)
        .on(events.Restarted, replaced);
      tell();
    },
    stop() {
      listen(undefined);
      track
        .off(events.Muted, changes)
        .off(events.Unmuted, changes)
        .off(events.Restarted, replaced);
      track.stopPreConnectBuffer();
      track.stop();
    },
  };
}
