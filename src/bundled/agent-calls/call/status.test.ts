/** The one line: the first thing of its order that is true. */
import { describe, expect, it } from "vitest";
import { type CallState, IDLE, statusOf } from "./state";
import { AGENT, AGENT_IDENTITY, WHERE } from "./testing";

const agent = (state: string) => ({
  identity: AGENT_IDENTITY,
  you: false,
  speaking: false,
  muted: false,
  state,
});
const live: CallState = {
  ...IDLE,
  phase: "live",
  where: WHERE,
  takenIn: true,
  people: [agent("listening")],
};
const line = (patch: Partial<CallState>) => statusOf({ ...live, ...patch });
const activity = (text: string, kind?: string) => ({
  reports: { troubles: {}, activity: text, kind },
});

describe("the status line", () => {
  it("says listening only once the agent takes the microphone in", () => {
    expect(line({})).toBe(`${AGENT.name} is listening`);
    expect(line({ takenIn: false })).toBe("Connecting…");
    expect(line({ takenIn: false, recording: true })).toBe(
      "Go ahead and talk, connecting…",
    );
  });

  it("invites to talk only while the page really keeps what is said", () => {
    const joining = { phase: "joining", takenIn: false } as const;
    expect(line({ ...joining, recording: true })).toBe(
      "Go ahead and talk, connecting…",
    );
    expect(line({ ...joining, recording: true, muted: true })).toBe(
      "Connecting…",
    );
    expect(line({ ...joining })).toBe("Connecting…");
  });

  it("puts the network before everything", () => {
    expect(line({ online: false, reconnecting: true })).toBe("You're offline");
    expect(line({ reconnecting: true, muted: true })).toBe(
      "Connection lost, trying again…",
    );
  });

  it("says who holds the microphone before what the agent does", () => {
    const held = { taken: true, people: [agent("speaking")] };
    expect(line(held)).toBe("Another app or tab is using your microphone");
  });

  it.each([
    ["searching", "Bee is searching"],
    ["reading", "Bee is reading"],
    ["drawing", "Bee is drawing"],
    ["chat", "Bee is reading the chat"],
    ["sending", "Bee is sending"],
    ["constructor", "Đang làm"],
    [undefined, "Đang làm"],
  ])("has words of its own for the kind %s", (kind, words) => {
    expect(line(activity("Đang làm", kind))).toBe(words);
  });

  it("orders what the agent does, silence and the microphone", () => {
    const thinking = { people: [agent("thinking")], silenced: true };
    expect(line(thinking)).toBe("Bee is thinking");
    expect(line({ people: [agent("speaking")], muted: true })).toBe(
      "Bee is speaking",
    );
    expect(line({ people: [agent("speaking")], silenced: true })).toBe(
      "Bee is silent",
    );
    expect(line({ silenced: true, muted: true })).toBe("Bee is silent");
    expect(line({ muted: true })).toBe("You're muted");
  });
});
