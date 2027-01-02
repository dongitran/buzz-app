/** The way into a call: what is said before the connection is there, and what
 * happens to it when the connection is slow or does not come. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalls, WHERE } from "./testing";
import type { FakeRoom } from "./testing";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);

/** A microphone that records, with so much time left after each new start. */
function recording(room: FakeRoom, left = 8_000) {
  let keeps = 0;
  room.microphone.record.mockImplementation(() => {
    keeps = left;
  });
  room.microphone.discard.mockImplementation(() => {
    keeps = 0;
  });
  room.microphone.keeps.mockImplementation(() => keeps);
}

describe("the door", () => {
  it("is asked for while the microphone opens, where permission is there", async () => {
    const { calls, ask, room } = fakeCalls();
    room.live.permission.mockResolvedValue("granted");
    room.live.microphone.mockReturnValue(new Promise(() => {}));
    calls.join(WHERE);
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("waits for the microphone while the browser asks, and says so at once", async () => {
    const { calls, ask, room } = fakeCalls();
    room.live.microphone.mockReturnValue(new Promise(() => {}));
    calls.join(WHERE);
    await settle();
    expect(ask).not.toHaveBeenCalled();
    expect(calls.snapshot()).toMatchObject({ asking: true, slow: false });
  });

  it("uses the ticket that it asked for early, once", async () => {
    const { calls, ask, room } = fakeCalls();
    room.live.permission.mockResolvedValue("granted");
    calls.join(WHERE);
    await settle();
    expect(calls.snapshot().phase).toBe("live");
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("what is said before the connection", () => {
  it("is kept from the moment the microphone is there", async () => {
    const { calls, room } = fakeCalls();
    recording(room);
    room.live.connect.mockReturnValue(new Promise(() => {}));
    calls.join(WHERE);
    await settle();
    expect(room.microphone.record).toHaveBeenCalledTimes(1);
    expect(calls.snapshot().recording).toBe(true);
  });

  it("begins anew for a try when too little time is left on it", async () => {
    const { calls, room } = fakeCalls();
    recording(room, 1_000);
    calls.join(WHERE);
    await settle();
    expect(room.microphone.record).toHaveBeenCalledTimes(2);
  });

  it("is not kept on the last try, which then waits as long as it takes", async () => {
    const { calls, room } = fakeCalls();
    recording(room);
    room.live.connect.mockRejectedValue(new Error("no route"));
    calls.join(WHERE);
    await settle();
    expect(room.live.connect).toHaveBeenCalledTimes(3);
    expect(room.microphone.discard).toHaveBeenCalledTimes(1);
  });

  it("is thrown away with Leave", async () => {
    const { calls, room } = fakeCalls();
    recording(room);
    room.live.connect.mockReturnValue(new Promise(() => {}));
    calls.join(WHERE);
    await settle();
    calls.leave();
    expect(room.microphone.stop).toHaveBeenCalled();
    expect(calls.snapshot().recording).toBe(false);
  });

  it("is silent from a Mute that is pressed before the microphone is there", async () => {
    const { calls, room } = fakeCalls();
    calls.join(WHERE);
    const pressed = calls.toggleMute();
    await settle();
    await pressed;
    expect(room.microphone.setMuted).toHaveBeenCalledWith(true);
    expect(calls.snapshot().muted).toBe(true);
    expect(room.microphone.setMuted.mock.invocationCallOrder[0]).toBeLessThan(
      room.microphone.record.mock.invocationCallOrder[0] ?? 0,
    );
  });
});

describe("the agent taking the microphone in", () => {
  it("is not taken for granted, and after five seconds sent again once", async () => {
    const { calls, room } = fakeCalls();
    calls.join(WHERE);
    await settle();
    room.people("listening", [], false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(calls.snapshot().unheard).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(room.joined.republish).toHaveBeenCalledTimes(1);
    room.takenIn();
    expect(calls.snapshot()).toMatchObject({ unheard: false, takenIn: true });
  });

  it("needs no second sending when it happens in time", async () => {
    const { calls, room } = fakeCalls();
    calls.join(WHERE);
    await settle();
    room.people();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(room.joined.republish).not.toHaveBeenCalled();
  });
});

describe("the microphone during a call", () => {
  async function inCall() {
    const fake = fakeCalls();
    fake.calls.join(WHERE);
    await settle();
    fake.room.people();
    return fake;
  }

  it("shows as off when it stops and no other takes its place", async () => {
    const { calls, room } = await inCall();
    room.held({ muted: true });
    expect(calls.snapshot()).toMatchObject({ muted: true, micLost: true });
    // Pressing Unmute asks for a microphone again; there is none.
    room.microphone.setMuted.mockRejectedValueOnce(new Error("none"));
    await calls.toggleMute();
    expect(calls.snapshot()).toMatchObject({ muted: true, micLost: true });
    await calls.toggleMute();
    expect(calls.snapshot()).toMatchObject({ muted: false, micLost: false });
  });

  it("says when another app holds it, and that it is back", async () => {
    const { calls, room } = await inCall();
    room.held({ taken: true });
    expect(calls.snapshot().taken).toBe(true);
    room.held({ taken: false });
    expect(calls.snapshot().taken).toBe(false);
  });

  it("is never opened again by itself once the person closed it", async () => {
    const { calls, room } = await inCall();
    await calls.toggleMute();
    room.microphone.setMuted.mockClear();
    room.held({ muted: false });
    expect(calls.snapshot().muted).toBe(true);
    expect(room.microphone.setMuted).not.toHaveBeenCalled();
  });

  it("is measured here, and a new track after a change of device too", async () => {
    const { calls, room } = await inCall();
    const drawn = vi.fn();
    const stop = calls.onLevel(drawn);
    room.level(0.4);
    expect(drawn).toHaveBeenCalledWith(0.4);
    stop();
    room.held({ media: {} as MediaStreamTrack });
    expect(room.meter.follow).toHaveBeenCalledTimes(2);
  });

  it("notes that the person talks while muted", async () => {
    const { calls, room } = await inCall();
    room.speaks(true);
    expect(calls.snapshot().talkingMuted).toBe(false);
    await calls.toggleMute();
    room.speaks(true);
    expect(calls.snapshot().talkingMuted).toBe(true);
    await calls.toggleMute();
    expect(calls.snapshot().talkingMuted).toBe(false);
  });
});

describe("the end of a call that the person did not end", () => {
  async function inCall() {
    const fake = fakeCalls();
    fake.calls.join(WHERE);
    await settle();
    fake.room.people();
    return fake;
  }

  it("is heard", async () => {
    const { room } = await inCall();
    room.close("lost");
    expect(room.meter.close).toHaveBeenLastCalledWith(true);
  });

  it("is silent when the person asked for silence, or ended it", async () => {
    const silenced = await inCall();
    await silenced.calls.toggleSilence();
    silenced.room.close("lost");
    expect(silenced.room.meter.close).toHaveBeenLastCalledWith(false);
    const left = await inCall();
    left.calls.leave();
    expect(left.room.meter.close).toHaveBeenLastCalledWith(false);
  });
});
