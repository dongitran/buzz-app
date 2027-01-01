/** Messages of one call as the relay hands them to the app, one of each kind the
 * contract gives, for the tests next to this folder. */
import type { ChannelMessage } from "../../../features/relay/contracts";
import type { RelaySession } from "../../../features/relay/session";
import type { ThreadSnapshot } from "../../../features/relay/threads";

export const AGENT = "1".repeat(64);
export const ANN = "a".repeat(64);
export const BEN = "b".repeat(64);
export const OTHER = "c".repeat(64);
export const CHANNEL = "0a1b2c3d-0000-4000-8000-00000000c4a7";
export const CALL = "0a1b2c3d-0000-4000-8000-00000000ca11";
export const STARTED = 1_798_790_400;

const call = { call: CALL, agent: AGENT } as const;

export const LIVE = {
  ...call,
  state: "live",
  started: STARTED,
  expires: STARTED + 300,
  people: [
    { pubkey: ANN, from: STARTED },
    { pubkey: BEN, from: STARTED + 60, until: STARTED + 300 },
  ],
} as const;

export const ENDED = {
  ...LIVE,
  state: "ended",
  ended: STARTED + 720,
  people: [
    { pubkey: ANN, from: STARTED, until: STARTED + 720 },
    { pubkey: BEN, from: STARTED + 60, until: STARTED + 300 },
  ],
  transcript: "e".repeat(64),
} as const;

export const FLOWCHART =
  "flowchart LR\n  A[Open the page] --> B{Got an account?}\n  B -->|Yes| C[Sign in]\n  B -->|No| D[Sign up]";

export const TABLE = [
  "root = Stack([card])",
  "card = Card([header, table])",
  'header = CardHeader("Three plans")',
  "table = Table([c0, c1])",
  'c0 = Col("Plan", ["Basic", "Plus"], "string")',
  'c1 = Col("Per month", [100000, 250000], "number")',
].join("\n");

const FILE = "f".repeat(64);

export const BOARDS = {
  mermaid: {
    ...call,
    rev: 1,
    kind: "mermaid",
    title: "How to sign in",
    content: FLOWCHART,
    shown: true,
  },
  openui: {
    ...call,
    rev: 2,
    kind: "openui",
    title: "Three plans",
    content: TABLE,
    shown: true,
    source: "The price page of example.org, 2027-01-01",
  },
  cleared: {
    ...call,
    rev: 3,
    kind: "openui",
    title: "Three plans",
    content: TABLE,
    shown: false,
  },
  sheet: {
    ...call,
    rev: 4,
    kind: "sheet",
    title: "revenue.xlsx",
    content: '{"columns":["A","B"],"rows":[],"merged":[]}',
    shown: true,
    file: { name: "revenue.xlsx", sha256: FILE },
    view: { sheet: "November", range: "A1:B2" },
  },
  screen: {
    ...call,
    rev: 5,
    kind: "screen",
    title: "Example Domain",
    content: "https://example.org/",
    shown: true,
  },
  picture: {
    ...call,
    rev: 6,
    kind: "picture",
    title: "Example Domain",
    content: `https://relay.example.org/media/${FILE}.jpg`,
    shown: true,
    source: "https://example.org/",
  },
} as const;

export const TRANSCRIPT = { ...call, part: 1 } as const;

let made = 0;

/** A message with `payload` as its data, signed by the agent unless said. */
export function dataMessage(
  schema: "voice-call" | "voice-board" | "voice-transcript",
  payload: unknown,
  changes: Partial<ChannelMessage> = {},
): ChannelMessage {
  made += 1;
  return {
    id: made.toString(16).padStart(64, "0"),
    channelId: CHANNEL,
    authorId: AGENT,
    createdAt: STARTED + made,
    content: "What other apps show",
    messageData: JSON.stringify({ schema, version: "1", payload }),
    mentions: [],
    attachments: [],
    reactions: [],
    replyCount: 0,
    participants: [],
    ...changes,
  } as ChannelMessage;
}

type Filled = {
  replies: readonly ChannelMessage[];
  status: ThreadSnapshot["status"];
};

function fakeView(filled: Filled, root: ChannelMessage | undefined) {
  const listeners = new Set<() => void>();
  const counts = { opened: 0, disposed: 0, refreshed: 0 };
  const view = {
    snapshot: (): ThreadSnapshot => ({
      status: filled.status,
      root,
      replies: filled.replies,
      error: undefined,
      canLoadMore: false,
      limited: false,
    }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh: async () => {
      counts.refreshed += 1;
    },
    loadMore: async () => {},
    dispose: () => {
      counts.disposed += 1;
    },
  };
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return { view, counts, changed };
}

/** A session with one thread that a test fills, as a relay would. */
export function fakeThread(root?: ChannelMessage) {
  const filled: Filled = { replies: [], status: "ready" };
  const { view, counts, changed } = fakeView(filled, root);
  const session = {
    thread: () => {
      counts.opened += 1;
      return view;
    },
  } as unknown as RelaySession;
  return {
    session,
    counts,
    /** Writes a board, or changes the one with this message ID. */
    draw(id: string, payload: object) {
      const message = dataMessage(
        "voice-board",
        { call: CALL, agent: AGENT, ...payload },
        { id },
      );
      filled.replies = [
        ...filled.replies.filter((row) => row.id !== id),
        message,
      ];
      changed();
    },
    fail() {
      filled.status = "error";
      changed();
    },
  };
}
