// Test-only relay stand-in for Work: a real relay session and outbox over an
// in-memory relay that refuses the way the web transport reports the real one.
import {
  eventDto,
  type ReadFilter,
  type RelayEvent,
} from "../../../features/relay/events";
import type { ArtifactSyncSink } from "../../../features/relay/artifact-sync";
import type { ArtifactSyncFilter } from "../../../features/relay/artifact-sync-filter";
import type { LiveCallbacks } from "../../../features/relay/live";
import { PublishRejected } from "../../../features/relay/outbox";
import { createRelaySession } from "../../../features/relay/session";
import {
  type Key,
  keypair,
  ownedProfile,
  signed,
} from "../../../features/relay/testing";
import type { RelayWriter } from "../../../features/relay/transport";
import { parseRevision } from "../model/parse";
import { updateRevision } from "../model/revision";
import type { Task, TaskContent } from "../model/types";

/** What goes wrong with the next publish of a kind. */
export type Fault =
  /** The relay never got it. */
  | "offline"
  /** It was accepted but the answer was lost. */
  | "lost-answer"
  | "refuse";

type Channel = {
  id: string;
  name: string;
  type: "stream" | "dm" | "forum";
  roles: Record<string, string>;
  updated: number;
  /** Seconds the channel lasts without activity, for a temporary one. */
  ttl?: number;
};

type Sink = Readonly<{ filter: ArtifactSyncFilter; sink: ArtifactSyncSink }>;

const tag = (event: RelayEvent, name: string) =>
  event.tags.find((entry) => entry[0] === name)?.[1];

const rejected = (message: string) =>
  new PublishRejected(
    message[0]?.toUpperCase() + message.slice(1),
    `invalid: ${message}`,
  );

const matches = (event: RelayEvent, filter: ReadFilter) =>
  (!filter.kinds || filter.kinds.includes(event.kind)) &&
  (!filter.ids || filter.ids.includes(event.id)) &&
  (!filter.authors || filter.authors.includes(event.pubkey)) &&
  (filter.since === undefined || event.created_at >= filter.since) &&
  Object.entries(filter).every(
    ([key, values]) =>
      !key.startsWith("#") ||
      !Array.isArray(values) ||
      event.tags.some(
        ([name, value]) => name === key.slice(1) && values.includes(value),
      ),
  );

/** What the relay takes in an artifact view; any other key is refused. */
function checkView(filter: ReadFilter): void {
  const known = ["artifact", "kinds", "limit", "offset"];
  if (
    Object.keys(filter).some(
      (key) => !key.startsWith("#") && !known.includes(key),
    )
  )
    throw new Error("unsupported artifact predicate");
  if (filter.artifact !== "current" && !filter["#d"])
    throw new Error("history and head require #d");
}

/** NIP-AR's compare-and-swap, in the relay's order. */
function checkHead(event: RelayEvent, prior: RelayEvent | undefined): void {
  const op = tag(event, "op");
  const stale = prior && tag(event, "prev") !== prior.id;
  // HTTP answers 409 with no relay text, whether taken or moved.
  if (op === "create" ? prior : !prior || stale)
    throw new PublishRejected(
      "conflict: the relay state changed; reload before writing again",
    );
  if (prior && (tag(prior, "op") === "delete") !== (op === "restore"))
    throw rejected(
      "deleted artifacts require restore; live artifacts cannot restore",
    );
}

class FakeRelay {
  readonly relay = keypair();
  readonly viewer = keypair();
  readonly channels = new Map<string, Channel>();
  readonly heads = new Map<string, RelayEvent>();
  readonly revisions: RelayEvent[] = [];
  readonly messages: RelayEvent[] = [];
  readonly deleted = new Set<string>();
  readonly profiles: RelayEvent[] = [];
  readonly sinks = new Set<Sink>();
  readonly published: RelayEvent[] = [];
  /** Every filter the session has read. */
  readonly reads: ReadFilter[] = [];
  /** Artifact reads fail, as when the connection drops. */
  readsFail = false;
  /** Run once just before the next revision is accepted: a racing writer. */
  beforeRevision: (() => void) | undefined;
  maxSync = 4096;
  private faults: { kind: number; fault: Fault }[] = [];
  private tick = 1_700_000_000;
  private readonly signedChannels = new Map<
    string,
    { state: string; events: RelayEvent[] }
  >();

  fault(kind: 9 | 45010, fault: Fault) {
    this.faults.push({ kind, fault });
  }

  readable(who: string, channelId: string) {
    const role = this.channels.get(channelId)?.roles[who];
    return !!role && role !== "writer";
  }

  addChannel(
    name: string,
    members: Readonly<Record<string, string>>,
    type: Channel["type"] = "stream",
  ): string {
    const id = crypto.randomUUID();
    this.tick += 1;
    this.channels.set(id, {
      id,
      name,
      type,
      roles: { [this.viewer.pubkey]: "member", ...members },
      updated: this.tick,
    });
    return id;
  }

  /** A temporary voice room, described the way the relay describes one. */
  addHuddle(members: Readonly<Record<string, string>>): string {
    const id = this.addChannel("", members);
    const channel = this.channels.get(id);
    if (channel) {
      channel.name = `huddle-${id.slice(0, 8)}`;
      channel.ttl = 3600;
    }
    return id;
  }

  removeMember(channelId: string, pubkey: string) {
    const channel = this.channels.get(channelId);
    if (!channel) return;
    delete channel.roles[pubkey];
    this.tick += 1;
    channel.updated = this.tick;
  }

  /** The relay's signed metadata, admins and roster of every channel. */
  channelEvents(): RelayEvent[] {
    return [...this.channels.values()].flatMap((channel) => {
      const state = JSON.stringify(channel);
      const cached = this.signedChannels.get(channel.id);
      if (cached?.state === state) return cached.events;
      const base = [
        ["d", channel.id],
        ["t", channel.type],
      ];
      const roster = Object.entries(channel.roles);
      const events = [
        signed(this.relay, {
          kind: 39000,
          created_at: channel.updated,
          content: "",
          tags: [
            ...base,
            ["name", channel.name],
            ["private"],
            ...(channel.ttl ? [["ttl", String(channel.ttl)]] : []),
          ],
        }),
        signed(this.relay, {
          kind: 39001,
          created_at: channel.updated,
          content: "",
          tags: base,
        }),
        signed(this.relay, {
          kind: 39002,
          created_at: channel.updated,
          content: "",
          tags: [...base, ...roster.map(([key, role]) => ["p", key, "", role])],
        }),
      ].map(eventDto);
      this.signedChannels.set(channel.id, { state, events });
      return events;
    });
  }

  private liveHeads() {
    return [...this.heads.values()].filter(
      (event) => tag(event, "op") !== "delete",
    );
  }

  query(filters: readonly ReadFilter[]): RelayEvent[] {
    this.reads.push(...filters);
    if (this.readsFail && filters.some((filter) => filter.artifact))
      throw new Error("Connection lost");
    return filters.flatMap((filter) => {
      if (filter.artifact) checkView(filter);
      const pool =
        filter.artifact === "history"
          ? [...this.revisions].reverse()
          : filter.artifact === "current"
            ? this.liveHeads()
            : [
                ...this.profiles,
                ...this.channelEvents(),
                ...this.messages.filter((item) => !this.deleted.has(item.id)),
              ].sort((a, b) => b.created_at - a.created_at);
      return pool
        .filter((event) => {
          const channel =
            tag(event, "h") ??
            (event.kind >= 39000 ? tag(event, "d") : undefined);
          return (
            (!channel || this.readable(this.viewer.pubkey, channel)) &&
            matches(event, filter)
          );
        })
        .slice(0, filter.limit);
    });
  }

  publish(event: RelayEvent): void {
    const index = this.faults.findIndex((item) => item.kind === event.kind);
    const fault =
      index < 0 ? undefined : this.faults.splice(index, 1)[0]?.fault;
    if (fault === "offline") throw new Error("Network unreachable");
    if (fault === "refuse") throw rejected("refused by the test relay");
    this.accept(event);
    if (fault === "lost-answer") throw new Error("Connection lost");
  }

  accept(event: RelayEvent): void {
    const channelId = tag(event, "h") ?? "";
    if (!this.channels.get(channelId)?.roles[event.pubkey])
      throw new PublishRejected(
        "Not a channel member",
        "restricted: not a channel member",
      );
    if (event.kind === 45010) {
      this.revision(event, channelId);
      return;
    }
    if (this.messages.some((item) => item.id === event.id)) return;
    const parent = event.tags.find(
      (entry) => entry[0] === "e" && entry[3] === "reply",
    )?.[1];
    if (parent && !this.anchor(parent, channelId))
      throw rejected("reply parent not found");
    this.messages.push(event);
    this.published.push(event);
  }

  private anchor(id: string, channelId: string) {
    return this.messages.some(
      (item) =>
        item.id === id && tag(item, "h") === channelId && !this.deleted.has(id),
    );
  }

  private revision(event: RelayEvent, channelId: string): void {
    const id = tag(event, "d") ?? "";
    if (this.heads.get(id)?.id === event.id) return;
    const race = this.beforeRevision;
    this.beforeRevision = undefined;
    race?.();
    const prior = this.heads.get(id);
    checkHead(event, prior);
    this.checkRoot(event, channelId, prior);
    this.heads.set(id, event);
    this.revisions.push(event);
    this.published.push(event);
    for (const { filter, sink } of this.sinks)
      if (filter["#h"].includes(channelId)) sink.event(event);
  }

  private checkRoot(
    event: RelayEvent,
    channelId: string,
    prior: RelayEvent | undefined,
  ): void {
    const root = tag(event, "root");
    const before = prior && tag(prior, "root");
    if (tag(event, "op") === "delete" && root !== before)
      throw rejected("delete preserves root");
    if (root && root !== before && !this.anchor(root, channelId))
      throw rejected("root must be an existing conversation anchor in home");
  }

  serve(entry: Sink): void {
    if (!this.sinks.has(entry)) return;
    const { filter, sink } = entry;
    const close = (reason: string) => {
      this.sinks.delete(entry);
      sink.closed(reason);
    };
    if (filter["#h"].some((id) => !this.readable(this.viewer.pubkey, id))) {
      close("restricted: channel access denied");
      return;
    }
    const { artifact: _artifact, ...tags } = filter;
    const heads = this.liveHeads().filter((event) =>
      matches(event, { ...tags, limit: 0 }),
    );
    if (heads.length > this.maxSync) {
      close("error: sync set exceeds max_events");
      return;
    }
    for (const head of heads) sink.event(head);
    sink.eose();
  }
}

export type WorkFixtureOptions = Readonly<{ artifactSync?: boolean }>;

/** The viewer, another person, and two agents that belong to the viewer. */
async function addPeople(relay: FakeRelay) {
  const bob = keypair();
  const scout = keypair();
  const helper = keypair();
  for (const [key, name] of [
    [relay.viewer, "Taylor"],
    [bob, "Bob"],
  ] as const)
    relay.profiles.push(
      eventDto(
        signed(key, { kind: 0, content: JSON.stringify({ name }), tags: [] }),
      ),
    );
  for (const [key, name] of [
    [scout, "Scout"],
    [helper, "Helper"],
  ] as const)
    relay.profiles.push(eventDto(await ownedProfile(key, relay.viewer, name)));
  return { bob, scout, helper };
}

function openSession(relay: FakeRelay, options: WorkFixtureOptions) {
  const { viewer } = relay;
  let live: LiveCallbacks | undefined;
  const writer: RelayWriter = {
    kinds: [9, 45010],
    sign: async (template) => eventDto(signed(viewer, template)),
    publish: async (event) => {
      relay.publish(event);
      return "";
    },
  };
  const owner = createRelaySession(
    {
      scope: "https://work.example.test",
      viewer: viewer.pubkey,
      relayAuthor: relay.relay.pubkey,
      media: () => undefined,
      query: async (filters) => relay.query(filters),
      writer,
      configArtifacts: writer,
      ...(options.artifactSync === false ? {} : { artifactSync: true }),
      subscribe(callbacks) {
        live = callbacks;
        callbacks.state({ status: "connected", routes: [] });
        return {
          update() {},
          retry() {},
          dispose() {},
          syncArtifacts(filter, sink) {
            const entry = { filter, sink };
            relay.sinks.add(entry);
            queueMicrotask(() => relay.serve(entry));
            return () => void relay.sinks.delete(entry);
          },
        };
      },
    },
    { outboxStorage: { load: () => [], save() {} } },
  );
  /** Delivers changed channel metadata and rosters to the session. */
  const announceChannels = () =>
    live?.receive(relay.channelEvents(), {
      phase: "live",
      sourceChannels: [...relay.channels.keys()],
    });
  return { session: owner.session, dispose: owner.dispose, announceChannels };
}

/** Messages that reach the channel without the app's controller. */
function otherMessages(relay: FakeRelay) {
  /** A message, such as the thread a task is made from. */
  function say(
    key: Key,
    channelId: string,
    content: string,
    thread?: Readonly<{
      root: string;
      mentions?: readonly string[];
      /** Seconds from now. */
      later?: number;
    }>,
  ): string {
    const event = eventDto(
      signed(key, {
        kind: 9,
        content,
        created_at: Math.floor(Date.now() / 1000) + (thread?.later ?? 0),
        tags: [
          ["h", channelId],
          ...(thread ? [["e", thread.root, "", "reply"]] : []),
          ...(thread?.mentions ?? []).map((pubkey) => ["p", pubkey]),
        ],
      }),
    );
    relay.accept(event);
    return event.id;
  }
  return { say };
}

/** The task as other people and the agent's tools read and write it. */
function otherEditors(relay: FakeRelay) {
  /** The current task, as another reader would see it. */
  function task(id: string): Task {
    const head = relay.heads.get(id);
    const parsed = head && parseRevision(head);
    if (parsed?.kind !== "live") throw new Error("No live task");
    return parsed.task;
  }

  /** A write by another person or by the agent's tools. */
  function write(
    key: Key,
    id: string,
    change: Partial<TaskContent> & { title?: string },
  ): Task {
    const head = task(id);
    const { title = head.title, ...content } = change;
    const template = updateRevision(
      head,
      { title, content: { ...head.content, ...content } },
      Math.floor(Date.now() / 1000),
    );
    relay.accept(eventDto(signed(key, template)));
    return task(id);
  }

  return { task, write };
}

export async function workFixture(options: WorkFixtureOptions = {}) {
  const relay = new FakeRelay();
  const people = await addPeople(relay);
  return {
    relay,
    viewer: relay.viewer,
    ...people,
    ...otherMessages(relay),
    ...otherEditors(relay),
    ...openSession(relay, options),
  };
}

export type WorkFixture = Awaited<ReturnType<typeof workFixture>>;
