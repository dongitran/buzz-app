/** What goes over the wire, with a stand-in for the library. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Door, liveKit, type RoomListener } from "./live";
import type { Microphone } from "./microphone";

type Stream = (reader: unknown, who: { identity: string }) => void;

const fake = vi.hoisted(() => {
  const rooms: FakeRoom[] = [];
  /** What the next connection does: by itself it comes up at once. */
  const next = { connect: () => Promise.resolve() };
  class FakeRoom {
    streams = new Map<string, Stream>();
    /** What is listened for on the person's own side of the room. */
    own = new Map<string, () => void>();
    order: string[] = [];
    fail: (reason: Error) => void = () => {};
    localParticipant = {
      identity: "me",
      attributes: {},
      isSpeaking: false,
      isMicrophoneEnabled: true,
      publishTrack: vi.fn(async (..._args: unknown[]) => {
        this.order.push("publish");
      }),
      unpublishTrack: vi.fn(async (..._args: unknown[]) => {}),
      on: (event: string, handler: () => void) => {
        this.own.set(event, handler);
      },
    };
    remoteParticipants = new Map();
    connect = vi.fn((..._args: unknown[]) => {
      this.order.push("connect");
      return new Promise<void>((resolve, reject) => {
        this.fail = reject;
        next.connect().then(resolve, reject);
      });
    });
    disconnect = vi.fn(async (..._args: unknown[]) =>
      this.fail(new Error("cancelled")),
    );
    constructor() {
      rooms.push(this);
    }
    on() {
      return this;
    }
    off() {
      return this;
    }
    registerTextStreamHandler(topic: string, handler: Stream) {
      this.streams.set(topic, handler);
    }
  }
  return { rooms, next, FakeRoom };
});

vi.mock("livekit-client", () => ({
  Room: fake.FakeRoom,
  RoomEvent: new Proxy({}, { get: (_, name) => name }),
  ParticipantEvent: new Proxy({}, { get: (_, name) => name }),
  Track: { Source: { Microphone: "microphone" }, Kind: { Audio: "audio" } },
  DisconnectReason: {},
}));

const DOOR: Door = { url: "ws://x", token: "t", agent: "a" };
const speaker = {
  element: { remove: () => {} } as unknown as HTMLAudioElement,
};
const mic = (keeps: number) =>
  ({ track: {}, keeps: () => keeps }) as unknown as Microphone;

function listening() {
  const listener = {
    people: vi.fn(),
    report: vi.fn(),
    caption: vi.fn(),
    sound: vi.fn(),
    takenIn: vi.fn(),
    reconnecting: vi.fn(),
    blocked: vi.fn(),
    closed: vi.fn(),
  } satisfies RoomListener;
  return listener;
}

const connect = (keeps = 0, listener = listening()) =>
  liveKit.connect(DOOR, mic(keeps), speaker, listener);

/** A stream whose words arrive when the test says so. */
function stream(attributes: Record<string, string> = {}) {
  let finish: (text: string) => void = () => {};
  const text = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const reader = {
    info: { id: "s", attributes },
    readAll: () => text,
    async *[Symbol.asyncIterator]() {
      yield await text;
    },
  };
  return { reader, finish };
}

beforeEach(() => {
  fake.rooms.length = 0;
  fake.next.connect = () => Promise.resolve();
});
afterEach(() => void vi.useRealTimers());

describe("connecting", () => {
  it("sends the microphone along, with what was said until then", async () => {
    await connect(5_000);
    const room = fake.rooms[0];
    expect(room?.order).toEqual(["publish", "connect"]);
    expect(room?.localParticipant.publishTrack).toHaveBeenCalledWith(
      {},
      { source: "microphone", preConnectBuffer: true },
    );
    expect(room?.connect).toHaveBeenCalledWith("ws://x", "t", {
      websocketTimeout: 4_000,
    });
  });

  it("hears from the participant that the microphone is taken in", async () => {
    // The agent may subscribe before the room counts as connected, and the
    // room then says nothing of it.
    let up = () => {};
    fake.next.connect = () =>
      new Promise((resolve) => {
        up = resolve;
      });
    const listener = listening();
    const joining = connect(5_000, listener);
    await vi.waitFor(() => expect(fake.rooms[0]?.own.size).toBe(1));
    fake.rooms[0]?.own.get("LocalTrackSubscribed")?.();
    expect(listener.takenIn).toHaveBeenCalled();
    up();
    await joining;
  });

  it("announces no recording where none is kept", async () => {
    await connect(0);
    expect(fake.rooms[0]?.localParticipant.publishTrack).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        preConnectBuffer: false,
      }),
    );
  });

  it("gives up a connection that would outlast the recording", async () => {
    vi.useFakeTimers();
    fake.next.connect = () => new Promise(() => {});
    const failed = vi.fn();
    connect(6_000).catch(failed);
    await vi.advanceTimersByTimeAsync(5_999);
    expect(failed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toHaveBeenCalled();
    expect(fake.rooms[0]?.disconnect).toHaveBeenCalledWith(false);
  });
});

describe("what arrives", () => {
  it("handles the agent's messages in the order in which it sent them", async () => {
    const listener = listening();
    await connect(0, listener);
    const take = fake.rooms[0]?.streams.get("meeting.events");
    const first = stream();
    const second = stream();
    take?.(first.reader, { identity: "agent" });
    take?.(second.reader, { identity: "agent" });
    second.finish("second");
    first.finish("first");
    await vi.waitFor(() => expect(listener.report).toHaveBeenCalledTimes(2));
    expect(listener.report.mock.calls.map(([, text]) => text)).toEqual([
      "first",
      "second",
    ]);
  });

  it("says of words whether more will come, by what ends the stream", async () => {
    const listener = listening();
    await connect(0, listener);
    const attributes = { "lk.segment_id": "1" };
    const { reader, finish } = stream(attributes);
    fake.rooms[0]?.streams.get("lk.transcription")?.(reader, {
      identity: "me",
    });
    // The trailer of the stream adds to the attributes.
    Object.assign(attributes, { "lk.transcription_final": "true" });
    finish("xin chào");
    await vi.waitFor(() =>
      expect(listener.caption).toHaveBeenLastCalledWith({
        segment: "1",
        identity: "me",
        text: "xin chào",
        final: true,
      }),
    );
  });
});
