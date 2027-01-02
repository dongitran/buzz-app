import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepPlaces } from "../../../features/agent-calls/contracts";
import examples from "./examples.json";
import {
  AGENT,
  AGENT_IDENTITY,
  fakeCalls,
  STRANGER,
  TICKET,
  WHERE,
} from "./testing";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);

async function inCall() {
  const fake = fakeCalls();
  fake.calls.join(WHERE);
  await settle();
  fake.room.people();
  return fake;
}

describe("joining", () => {
  it("takes the microphone, asks for a ticket and goes in with it", async () => {
    const { calls, ask, room } = await inCall();
    expect(calls.snapshot().phase).toBe("live");
    expect(ask).toHaveBeenCalledWith(WHERE.relay, WHERE.channelId, undefined);
    expect(room.live.connect.mock.calls[0]?.[0]).toEqual({
      url: examples.web.join.url,
      token: examples.web.join.token,
      agent: AGENT.pubkey,
    });
  });

  it("happens once when it is pressed twice", async () => {
    const { calls, ask } = fakeCalls();
    calls.join(WHERE);
    calls.join(WHERE);
    await settle();
    calls.join(WHERE);
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["bad_request", /reload the page/i],
    ["bad_signature", /clock/i],
    ["not_allowed", /not allowed to call Bee/i],
    ["notice_needed", /notice/i],
    ["no_agent_here", /Bee can't be called/i],
    ["too_large", /reload the page/i],
    ["full", /full/i],
    ["too_many_requests", /too many/i],
    ["no_minutes_left", /used up/i],
    ["not_ready", /Bee isn't ready/i],
    ["offline", /no connection/i],
    ["something_new", /Bee isn't ready/i],
  ])("says in words why %s refuses it", async (error, words) => {
    const { calls, room } = fakeCalls({ ok: false, error });
    calls.join(WHERE);
    await settle();
    expect(calls.snapshot().phase).toBe("failed");
    expect(calls.snapshot().message).toMatch(words);
    expect(room.microphone.stop).toHaveBeenCalled();
    expect(room.live.connect).not.toHaveBeenCalled();
  });

  it.each([
    ["NotAllowedError", /blocks the microphone\. Allow it/],
    ["NotFoundError", /no microphone was found/i],
    ["NotReadableError", /in use/i],
    ["TypeError", /couldn't be loaded/i],
  ])("says what to do when the microphone gives %s", async (name, words) => {
    const { calls, ask, room } = fakeCalls();
    room.live.microphone.mockRejectedValue(
      Object.assign(new Error("denied"), { name }),
    );
    calls.join(WHERE);
    await settle();
    expect(calls.snapshot().phase).toBe("failed");
    expect(calls.snapshot().message).toMatch(words);
    expect(ask).not.toHaveBeenCalled();
  });

  it("tries three tickets, then says that it cannot connect", async () => {
    const { calls, ask, room } = fakeCalls();
    room.live.connect.mockRejectedValue(new Error("no route"));
    calls.join(WHERE);
    await settle();
    expect(ask).toHaveBeenCalledTimes(3);
    expect(calls.snapshot().message).toMatch(/couldn't connect/i);
  });

  it("says after a moment what it waits for", async () => {
    const { calls, room } = fakeCalls();
    room.live.microphone.mockReturnValue(new Promise(() => {}));
    calls.join(WHERE);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls.snapshot()).toMatchObject({
      slow: true,
      step: "microphone",
    });
  });

  it("knows after three seconds whether the agent can be heard", async () => {
    const { calls, room } = await inCall();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(calls.snapshot()).toMatchObject({ late: true, heard: false });
    room.sound(STRANGER);
    expect(calls.snapshot().heard).toBe(false);
    room.sound();
    expect(calls.snapshot().heard).toBe(true);
  });
});

describe("whom to call", () => {
  const DOT = { pubkey: "5".repeat(64), name: "Dot" };
  const place = (agent: typeof AGENT) => ({
    relay: WHERE.relay,
    channel: WHERE.channelId,
    agent,
  });
  afterEach(() => keepPlaces([]));

  it("is named only where the channel has several agents", async () => {
    keepPlaces([place(AGENT)]);
    const alone = fakeCalls();
    alone.calls.join(WHERE);
    await settle();
    expect(alone.ask.mock.calls[0]?.[2]).toBeUndefined();
    keepPlaces([place(AGENT), place(DOT)]);
    const among = fakeCalls();
    among.calls.join(WHERE);
    await settle();
    expect(among.ask.mock.calls[0]?.[2]).toBe(AGENT.pubkey);
  });

  it("leaves the call that is on for another agent, not for the same", async () => {
    keepPlaces([place(AGENT), place(DOT)]);
    const { calls, ask, room } = await inCall();
    calls.join(WHERE);
    expect(room.joined.leave).not.toHaveBeenCalled();
    ask.mockResolvedValue({ ...TICKET, agent: DOT });
    calls.join({ ...WHERE, agent: DOT });
    expect(room.joined.leave).toHaveBeenCalled();
    await settle();
    expect(ask).toHaveBeenLastCalledWith(
      WHERE.relay,
      WHERE.channelId,
      DOT.pubkey,
    );
    expect(calls.snapshot()).toMatchObject({
      phase: "live",
      where: { agent: DOT },
    });
  });

  it("is never somebody else than the one who was called", async () => {
    const { calls, room } = fakeCalls({ ...TICKET, agent: DOT });
    calls.join(WHERE);
    await settle();
    expect(calls.snapshot().phase).toBe("failed");
    expect(calls.snapshot().message).toMatch(/Bee can't be called/);
    expect(room.live.connect).not.toHaveBeenCalled();
  });
});

describe("the end of a call", () => {
  it("comes when the person leaves, and nothing stays open", async () => {
    const { calls, room } = await inCall();
    calls.leave();
    expect(calls.snapshot()).toMatchObject({
      phase: "over",
      message: "You left the call.",
    });
    expect(room.joined.leave).toHaveBeenCalled();
    expect(room.microphone.stop).toHaveBeenCalled();
  });

  it("comes when another account signs in, not while one connects", async () => {
    const { calls, room } = await inCall();
    calls.accountIs(undefined);
    calls.accountIs(WHERE.viewer);
    expect(calls.snapshot().phase).toBe("live");
    calls.accountIs("b".repeat(64));
    expect(calls.snapshot().phase).toBe("idle");
    expect(room.joined.leave).toHaveBeenCalled();
  });

  it.each([
    ["the agent says so", "report"],
    ["the room says so", "close"],
  ])("does not come back by itself when %s", async (_who, how) => {
    const { calls, ask, room } = await inCall();
    if (how === "report") room.report({ type: "out", why: "elsewhere" });
    else room.close("elsewhere");
    expect(calls.snapshot().message).toMatch(/another tab or device/);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("has the reason that the agent gave before it closed the room", async () => {
    const { calls, room } = await inCall();
    room.report({ type: "ending", in: 0, why: "quiet" });
    room.close("deleted");
    expect(calls.snapshot().phase).toBe("over");
    expect(calls.snapshot().message).toMatch(/nobody asked/i);
  });

  it("can be joined again, with a new ticket, after a lost connection", async () => {
    const { calls, ask, room } = await inCall();
    room.close("lost");
    expect(calls.snapshot().message).toMatch(/connection .* was lost/i);
    calls.join(WHERE);
    await settle();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(calls.snapshot().phase).toBe("live");
  });
});

describe("what the agent reports", () => {
  it("is taken from the agent alone", async () => {
    const { calls, room } = await inCall();
    room.report({ type: "activity", text: "Trust me" }, STRANGER);
    room.report({ type: "out", why: "elsewhere" }, STRANGER);
    expect(calls.snapshot().phase).toBe("live");
    expect(calls.snapshot().reports.activity).toBeUndefined();
  });

  it("is read from every example of the protocol", async () => {
    const { calls, room } = await inCall();
    for (const report of examples.room)
      if (report.type !== "out") room.report(report);
    const card = "c".repeat(64);
    const board = { rev: 1, message: "d".repeat(64) };
    expect(calls.snapshot().reports).toEqual({
      card,
      activity: undefined,
      board,
      pointer: { rev: 1, target: null, seen: null },
      troubles: {},
      ending: { seconds: 0, why: "stopped" },
    });
    room.report(examples.room.find((report) => report.type === "out"));
    expect(calls.snapshot().phase).toBe("over");
  });

  it("is left alone when it cannot be read", async () => {
    const { calls, room } = await inCall();
    room.report("not a report");
    room.report({ type: "pointer", rev: -1 });
    expect(calls.snapshot().reports).toEqual({ troubles: {} });
  });
});

describe("the three falling notes", () => {
  it("are heard when nobody here asked for the end", async () => {
    const { room } = await inCall();
    room.close("lost");
    expect(room.meter.close).toHaveBeenLastCalledWith(true);
  });

  it("are not heard after Leave, nor while the agent is silenced", async () => {
    const left = await inCall();
    left.calls.leave();
    expect(left.room.meter.close).toHaveBeenLastCalledWith(false);
    const silenced = await inCall();
    await silenced.calls.toggleSilence();
    silenced.room.close("lost");
    expect(silenced.room.meter.close).toHaveBeenLastCalledWith(false);
  });
});

describe("a place that the agent points at", () => {
  it("may have a name of 40 characters", async () => {
    const { calls, room } = await inCall();
    const target = "n".repeat(40);
    room.report({ type: "pointer", rev: 1, target, seen: [target] });
    expect(calls.snapshot().reports.pointer).toEqual({
      rev: 1,
      target,
      seen: [target],
    });
  });
});

describe("the sound of the agent", () => {
  it("stops at once for this answer and is back for the next", async () => {
    const { calls, room } = await inCall();
    room.people("speaking");
    const stopped = calls.interrupt();
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(false);
    await stopped;
    expect(room.joined.ask).toHaveBeenCalledWith(
      AGENT_IDENTITY,
      "meeting.stop",
      "",
    );
    room.people("listening");
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(true);
  });

  it("is back for an answer that starts right out of listening", async () => {
    const { calls, room } = await inCall();
    room.people("listening");
    await calls.interrupt();
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(false);
    room.people("speaking");
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(true);
  });

  it("stays off until the person lets the agent speak again", async () => {
    const { calls, room } = await inCall();
    await calls.toggleSilence();
    room.people("speaking");
    room.people("listening");
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(false);
    expect(room.joined.ask).toHaveBeenLastCalledWith(
      AGENT_IDENTITY,
      "meeting.silence",
      '{"on":true}',
    );
    await calls.toggleSilence();
    expect(room.joined.setAudible).toHaveBeenLastCalledWith(true);
  });

  it("is still muted when the microphone cannot be", async () => {
    const { calls, room } = await inCall();
    room.microphone.setMuted.mockRejectedValueOnce(new Error("no"));
    await calls.toggleMute();
    expect(calls.snapshot().muted).toBe(false);
    await calls.toggleMute();
    expect(calls.snapshot().muted).toBe(true);
  });
});

describe("what a board became", () => {
  it("is told to the agent once for each revision, within its limits", async () => {
    const { calls, room } = await inCall();
    const places = Array.from({ length: 250 }, (_, index) => `${index}`);
    calls.shown({ rev: 1, ok: true, places });
    calls.shown({ rev: 1, ok: true, places });
    calls.shown({ rev: 2, ok: false, error: "x".repeat(400) });
    const told = room.joined.ask.mock.calls.map(([, , payload]) =>
      JSON.parse(payload),
    );
    expect(told).toHaveLength(2);
    expect(told[0].places).toHaveLength(200);
    expect(told[1]).toEqual({ rev: 2, ok: false, error: "x".repeat(300) });
  });
});
