/** A room and a service that tests can steer, in place of LiveKit and of the
 * service of calls. The values are those of the examples of the protocol. */
import { vi } from "vitest";
import type { Profile } from "../../../features/relay/contracts";
import type { RelaySession } from "../../../features/relay/session";
import examples from "./examples.json";
import type { Answer } from "./host";
import type { Live, Lost, Microphone, RoomListener } from "./live";
import type { Held } from "./microphone";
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

/** A microphone that keeps nothing unless a test says that it does. */
function fakeMicrophone() {
  let changed: ((held: Held) => void) | undefined;
  const media = {} as MediaStreamTrack;
  let muted = false;
  const microphone = {
    track: {} as Microphone["track"],
    record: vi.fn(),
    keeps: vi.fn(() => 0),
    discard: vi.fn(),
    hold: vi.fn(),
    resume: vi.fn(),
    setMuted: vi.fn(async (next: boolean) => {
      muted = next;
    }),
    watch: vi.fn((listener: (held: Held) => void) => {
      changed = listener;
      listener({ muted, taken: false, media });
    }),
    stop: vi.fn(),
  };
  /** What becomes of the microphone by itself. */
  const held = (now: Partial<Held>) =>
    changed?.({ muted, taken: false, media, ...now });
  return { microphone, held };
}

function fakeMeter() {
  let draw = (_level: number) => {};
  let speech = (_speaking: boolean) => {};
  const meter = {
    follow: vi.fn(),
    draw: (drawn: (level: number) => void) => {
      draw = drawn;
    },
    speech: (changed: (speaking: boolean) => void) => {
      speech = changed;
    },
    close: vi.fn(),
  };
  return {
    meter,
    level: (level: number) => draw(level),
    speaks: (speaking: boolean) => speech(speaking),
  };
}

export function fakeRoom() {
  let listener: RoomListener | undefined;
  const { microphone, held } = fakeMicrophone();
  const { meter, level, speaks } = fakeMeter();
  const joined = {
    republish: vi.fn(async () => {}),
    setAudible: vi.fn((_audible: boolean) => {}),
    ask: vi.fn(
      async (_identity: string, _method: string, _payload: string) => "",
    ),
    play: vi.fn(async () => {}),
    leave: vi.fn(async () => {}),
  };
  const live = {
    speaker: vi.fn(() => ({
      element: { remove: vi.fn() } as unknown as HTMLAudioElement,
    })),
    meter: vi.fn(() => meter),
    prepare: vi.fn(),
    permission: vi.fn(
      async (): Promise<PermissionState | undefined> => "prompt",
    ),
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
    meter,
    held,
    level,
    speaks,
    takenIn: () => listener?.takenIn(),
    reconnecting: (on: boolean) => listener?.reconnecting(on),
    /** The person and the agent are in the room, the agent doing `state`, and
     * whoever else is named. The agent takes the microphone in, unless
     * `takesIn` says otherwise. */
    people(
      state = "listening",
      others: readonly string[] = [],
      takesIn = true,
    ) {
      if (takesIn) listener?.takenIn();
      listener?.people([
        person(YOU, true),
        person(AGENT_IDENTITY, false, state),
        ...others.map((identity) => person(identity, false)),
      ]);
    },
    report(value: unknown, from = AGENT_IDENTITY) {
      listener?.report(from, JSON.stringify(value));
    },
    caption(segment: string, identity: string, text: string, final = true) {
      listener?.caption({ segment, identity, text, final });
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

/** What the app knows about a channel: names, proved owners, members. */
export function fakeSession({
  names = {},
  owners = {},
  agents = [],
  members = [],
  about = {},
}: {
  names?: Record<string, string>;
  owners?: Record<string, string>;
  /** Keys whose profile says that it is an agent's. */
  agents?: readonly string[];
  members?: readonly string[];
  /** What profiles say of what somebody is good at. */
  about?: Record<string, string>;
} = {}): RelaySession {
  const profiles = new Map(
    [...new Set([...Object.keys(names), ...Object.keys(about), ...agents])].map(
      (pubkey) => [
        pubkey,
        {
          name: names[pubkey] ?? "",
          about: about[pubkey],
          isAgent: agents.includes(pubkey) || undefined,
        } as Profile,
      ],
    ),
  );
  const list = { channels: [{ id: WHERE.channelId, members }] };
  const choices = { identities: [], archives: { status: "ready" } };
  const nothing = () => () => {};
  return {
    media: () => undefined,
    profiles: {
      snapshot: () => profiles,
      subscribe: nothing,
      ensure: async () => {},
      owner: (pubkey: string) => owners[pubkey],
    },
    channels: { list: () => list, subscribeList: nothing },
    agentChoices: {
      snapshot: () => choices,
      subscribe: nothing,
      retain: nothing,
      ensure: () => {},
    },
  } as unknown as RelaySession;
}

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
