/** A room and a service that tests can steer, in place of LiveKit and of the
 * service of calls. The values are those of the examples of the protocol. */
import { vi } from "vitest";
import examples from "./examples.json";
import type { Answer } from "./host";
import type { Live, Lost, Microphone, RoomListener } from "./live";
import { Calls } from "./service";
import type { Where } from "./state";

export const AGENT = examples.web.join.agent;
export const YOU = examples.web.join.identity;
export const AGENT_IDENTITY = `${AGENT.pubkey}:${"2".repeat(32)}`;
export const STRANGER = `${"3".repeat(64)}:${"4".repeat(32)}`;
export const TICKET: Extract<Answer, { ok: true }> = {
  ok: true,
  ...examples.web.join,
};
export const WHERE: Where = {
  viewer: YOU.split(":")[0] ?? "",
  relay: examples.web.join_request.relay,
  channelId: examples.web.join_request.channel,
  channelName: "general",
  agent: AGENT,
};

const person = (identity: string, you: boolean, state?: string) => ({
  identity,
  you,
  speaking: false,
  muted: false,
  state,
});

export function fakeRoom() {
  let listener: RoomListener | undefined;
  const joined = {
    setMuted: vi.fn(async (_muted: boolean) => {}),
    setAudible: vi.fn((_audible: boolean) => {}),
    ask: vi.fn(
      async (_identity: string, _method: string, _payload: string) => "",
    ),
    play: vi.fn(async () => {}),
    leave: vi.fn(async () => {}),
  };
  const microphone = { track: {} as Microphone["track"], stop: vi.fn() };
  const live = {
    speaker: vi.fn(() => ({
      element: { remove: vi.fn() } as unknown as HTMLAudioElement,
    })),
    microphone: vi.fn(async (): Promise<Microphone> => microphone),
    connect: vi.fn(async (...args: Parameters<Live["connect"]>) => {
      listener = args[3];
      return joined;
    }),
  };
  return {
    live,
    joined,
    microphone,
    /** The person and the agent are in the room, the agent doing `state`. */
    people(state = "listening") {
      listener?.people([
        person(YOU, true),
        person(AGENT_IDENTITY, false, state),
      ]);
    },
    report(value: unknown, from = AGENT_IDENTITY) {
      listener?.report(from, JSON.stringify(value));
    },
    caption(segment: string, identity: string, text: string) {
      listener?.caption({ segment, identity, text });
    },
    sound(identity = AGENT_IDENTITY) {
      listener?.sound(identity);
    },
    close(why: Lost) {
      listener?.closed(why);
    },
    blocked(on: boolean) {
      listener?.blocked(on);
    },
  };
}
export type FakeRoom = ReturnType<typeof fakeRoom>;

export function fakeCalls(answer: Answer = TICKET) {
  const room = fakeRoom();
  const ask = vi.fn(
    async (
      _relay: string,
      _channel: string,
      _agent?: string,
    ): Promise<Answer> => answer,
  );
  return { room, ask, calls: new Calls(room.live, ask) };
}
