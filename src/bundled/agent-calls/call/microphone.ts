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
/** What is kept of a gap in a call: so much of it, from its start. */
const GAP_MS = 8_000;

/** The library ends a recording after 10 s and throws it away, and a gap in a
 * call can last longer. So its clock is stopped and the recorder pauses by
 * itself instead. Inner parts of the pinned library: `gap.test.ts` runs the
 * real one and fails when they change. */
type Inner = {
  autoStopPreConnectBuffer?: ReturnType<typeof setTimeout>;
  localTrackRecorder?: MediaRecorder | undefined;
};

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
  /** Keeps the first seconds of a gap in the call, for however long it lasts.
   * Nothing changes while one is held already. */
  hold(): void;
  /** The way may be back: what is said is recorded again, for as long. */
  resume(): void;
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
  let gap = false;
  let pausing: ReturnType<typeof setTimeout> | undefined;
  const inner = track as unknown as Inner;
  const pauseLater = () => {
    clearTimeout(pausing);
    pausing = setTimeout(() => {
      const recorder = inner.localTrackRecorder;
      if (recorder?.state === "recording") recorder.pause();
    }, GAP_MS);
  };
  const forget = () => {
    clearTimeout(pausing);
    gap = false;
    track.stopPreConnectBuffer();
  };
  const begin = () => {
    forget();
    track.startPreConnectBuffer(SLICE_MS);
    since = Date.now();
  };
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
      if (recordable()) begin();
    },
    keeps() {
      if (!track.hasPreConnectBuffer) return 0;
      // A held gap does not run out while it waits.
      return gap ? GAP_MS : Math.max(0, since + KEPT_MS - Date.now());
    },
    discard: forget,
    hold() {
      // The one that is held was sent once the recorder is gone.
      if (!recordable() || (gap && track.hasPreConnectBuffer)) return;
      begin();
      clearTimeout(inner.autoStopPreConnectBuffer);
      gap = true;
      pauseLater();
    },
    resume() {
      const recorder = inner.localTrackRecorder;
      if (!gap || recorder?.state !== "paused") return;
      recorder.resume();
      pauseLater();
    },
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
      forget();
      track.stop();
    },
  };
}
