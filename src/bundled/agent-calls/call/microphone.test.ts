/** What the microphone keeps and says of itself. */
import { TrackEvent } from "livekit-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { microphoneOf } from "./microphone";

function fakeTrack() {
  const handlers = new Map<string, Set<() => void>>();
  const media = () =>
    Object.assign(new EventTarget(), { muted: false }) as EventTarget & {
      muted: boolean;
    };
  const track = {
    mediaStreamTrack: media(),
    isMuted: false,
    hasPreConnectBuffer: false,
    startPreConnectBuffer: vi.fn(() => {
      track.hasPreConnectBuffer = true;
    }),
    stopPreConnectBuffer: vi.fn(() => {
      track.hasPreConnectBuffer = false;
    }),
    stop: vi.fn(),
    on(event: string, handler: () => void) {
      handlers.set(event, (handlers.get(event) ?? new Set()).add(handler));
      return track;
    },
    off(event: string, handler: () => void) {
      handlers.get(event)?.delete(handler);
      return track;
    },
  };
  const emit = (event: string) => {
    for (const handler of handlers.get(event) ?? []) handler();
  };
  const microphone = microphoneOf(track as never, TrackEvent);
  return { track, emit, microphone, media };
}

const webm = (supported: boolean) =>
  vi.stubGlobal("MediaRecorder", {
    isTypeSupported: (type: string) =>
      supported && type === "audio/webm;codecs=opus",
  });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what is kept until the connection is there", () => {
  it("can wait 8 s for a connection", () => {
    webm(true);
    const { microphone } = fakeTrack();
    microphone.record();
    expect(microphone.keeps()).toBe(8_000);
    vi.advanceTimersByTime(8_000);
    expect(microphone.keeps()).toBe(0);
    microphone.record();
    expect(microphone.keeps()).toBe(8_000);
  });

  it("is not recorded where the browser has no WebM with Opus", () => {
    webm(false);
    const { microphone, track } = fakeTrack();
    microphone.record();
    expect(track.startPreConnectBuffer).not.toHaveBeenCalled();
    expect(microphone.keeps()).toBe(0);
  });

  it("is thrown away when the microphone stops", () => {
    webm(true);
    const { microphone, track } = fakeTrack();
    microphone.record();
    microphone.stop();
    expect(track.hasPreConnectBuffer).toBe(false);
    expect(track.stop).toHaveBeenCalled();
  });
});

describe("what becomes of the microphone", () => {
  it("is told when muted, when taken, and when another one replaces it", () => {
    const { microphone, track, emit, media } = fakeTrack();
    const changed = vi.fn();
    microphone.watch(changed);
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ muted: false, taken: false }),
    );
    track.mediaStreamTrack.muted = true;
    track.mediaStreamTrack.dispatchEvent(new Event("mute"));
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ taken: true }),
    );
    const before = track.mediaStreamTrack;
    track.mediaStreamTrack = media();
    emit(TrackEvent.Restarted);
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ taken: false, media: track.mediaStreamTrack }),
    );
    changed.mockClear();
    before.dispatchEvent(new Event("unmute"));
    expect(changed).not.toHaveBeenCalled();
    track.isMuted = true;
    emit(TrackEvent.Muted);
    expect(changed).toHaveBeenLastCalledWith(
      expect.objectContaining({ muted: true }),
    );
    microphone.stop();
    changed.mockClear();
    emit(TrackEvent.Muted);
    track.mediaStreamTrack.dispatchEvent(new Event("mute"));
    expect(changed).not.toHaveBeenCalled();
  });
});
