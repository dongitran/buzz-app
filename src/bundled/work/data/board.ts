import type { ArtifactSyncView } from "../../../features/relay/artifact-sync";
import type { ChannelSummary } from "../../../features/relay/contracts";
import type { EventData } from "../../../features/relay/events";
import type { RelaySession } from "../../../features/relay/session";
import { TASK_KIND } from "../model/parse";
import { OPEN_STATUSES, type Task, TASK_TYPE } from "../model/types";
import type { BoardState } from "./controller";
import { taskOf } from "./effects";
import { channelKnown, holdsTasks, listSettled } from "./people";

const CHANNELS_PER_VIEW = 250;
/** The relay refuses a sync of more heads than it can snapshot. */
const OVER_MAX = /sync set exceeds max_events/;

type View = Readonly<{
  channels: readonly string[];
  sync: ArtifactSyncView;
  stop(): void;
}>;

const keyOf = (channels: readonly string[]) => channels.join(",");

const halves = (channels: readonly string[]) => [
  channels.slice(0, channels.length >> 1),
  channels.slice(channels.length >> 1),
];

const chunks = (ids: readonly string[]) => {
  const parts: (readonly string[])[] = [];
  for (let start = 0; start < ids.length; start += CHANNELS_PER_VIEW)
    parts.push(ids.slice(start, start + CHANNELS_PER_VIEW));
  return parts;
};

const option = ({ id, name, readOnly, members }: ChannelSummary) => ({
  id,
  name,
  writable: !readOnly,
  members,
});

const sameRoster = (a: readonly string[] = [], b: readonly string[] = []) =>
  a === b ||
  (a.length === b.length && a.every((key, index) => key === b[index]));

/** Whether the board would say the same about a channel and its members. */
const sameChannel = (a: ChannelSummary, b: ChannelSummary | undefined) =>
  a.id === b?.id &&
  a.name === b.name &&
  a.readOnly === b.readOnly &&
  sameRoster(a.members, b.members);

/** The tasks of every stream channel the viewer joined, or of `only` one of
 * them, kept current. */
export class BoardViews {
  private readonly session: RelaySession;
  private readonly changed: () => void;
  private readonly only: string | undefined;
  private readonly views = new Map<string, View>();
  /** Chunks the relay refused as `restricted`, split to find the channel. */
  private readonly splits = new Map<string, readonly (readonly string[])[]>();
  /** Chunks too large to hold with their ended tasks. */
  private readonly capped = new Set<string>();
  /** Channels the viewer may not read, with the role they had then. */
  private readonly excluded = new Map<string, string | undefined>();
  private readonly held = new Map<string, readonly Task[]>();
  private readonly parsed = new WeakMap<EventData, Task | null>();
  private channels: readonly ChannelSummary[] = [];
  /** The channels `options` was made from. */
  private shown: readonly ChannelSummary[] = [];
  private options: BoardState["channels"] = [];
  private failure: string | undefined;
  /** Once true, a view that loads again doesn't hide what is shown. */
  private loaded = false;
  private unsubscribe: (() => void) | undefined;

  constructor(session: RelaySession, changed: () => void, only?: string) {
    this.session = session;
    this.changed = changed;
    this.only = only;
  }

  start() {
    this.unsubscribe = this.session.channels.subscribeList(() => this.plan(), {
      traffic: false,
    });
    this.session.channels.ensureList();
    this.plan();
  }

  stop() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    for (const key of [...this.views.keys()]) this.close(key);
    for (const map of [this.splits, this.excluded, this.held]) map.clear();
    this.capped.clear();
    this.channels = [];
    this.failure = undefined;
    this.loaded = false;
  }

  read(): Omit<BoardState, "activity"> {
    const error =
      this.failure ??
      this.snapshots().find((view) => view.status === "error")?.error;
    return {
      status: this.status(error),
      channels: this.list(),
      tasks: this.channels.flatMap(
        (channel) => this.held.get(channel.id) ?? [],
      ),
      closedOmitted: [...this.views.keys()].some((key) => this.capped.has(key)),
      ...(error ? { error } : {}),
    };
  }

  /** The same list until a channel or its members change: the UI asks who can
   * be given a task again whenever it gets a new one. */
  private list(): BoardState["channels"] {
    const shown = this.channels
      .filter((channel) => !this.excluded.has(channel.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    const same =
      shown.length === this.shown.length &&
      shown.every((channel, index) => sameChannel(channel, this.shown[index]));
    if (!same) {
      this.shown = shown;
      this.options = shown.map(option);
    }
    return this.options;
  }

  find(channelId: string, id: string): Task | undefined {
    return this.held.get(channelId)?.find((task) => task.id === id);
  }

  findByThread(channelId: string, root: string): Task | undefined {
    return this.held.get(channelId)?.find((task) => task.root === root);
  }

  /** Whether a view may still bring the tasks of `channelId`. */
  pending(channelId: string): boolean {
    return (
      !channelKnown(this.session, channelId) ||
      [...this.views.values()].some(
        (view) =>
          view.channels.includes(channelId) &&
          view.sync.snapshot().status === "loading",
      )
    );
  }

  private snapshots() {
    return [...this.views.values()].map((view) => view.sync.snapshot());
  }

  private status(error: string | undefined): BoardState["status"] {
    const states = this.snapshots().map((view) => view.status);
    if (states.includes("unsupported")) return "unsupported";
    if (error) return "error";
    if (this.listed() && !states.includes("loading")) this.loaded = true;
    return this.loaded ? "ready" : "loading";
  }

  /** Before any channel is known to be a stream, one may still turn out so. */
  private listed() {
    const { channels } = this.session.channels.list();
    return (
      listSettled(this.session) &&
      (this.channels.length > 0 ||
        !channels.some((channel) => channel.metadataPending))
    );
  }

  /** Opens the views the channel list needs and closes the rest. */
  private plan() {
    const list = this.session.channels.list();
    const { only } = this;
    this.channels = list.channels.filter(
      (channel) => holdsTasks(channel) && (!only || channel.id === only),
    );
    this.forget();
    this.failure =
      list.status === "error" && !this.channels.length
        ? (list.error ?? "Channels couldn't be loaded.")
        : undefined;
    const next = this.wanted();
    for (const key of [...this.views.keys()])
      if (!next.has(key)) this.close(key);
    for (const [key, ids] of next)
      if (!this.views.has(key)) this.open(key, ids);
    this.changed();
  }

  private roleOf(id: string) {
    return this.channels.find((channel) => channel.id === id)?.viewerRole;
  }

  /** Drops what no longer applies to the current channel list. */
  private forget() {
    const ids = new Set(this.channels.map((channel) => channel.id));
    for (const [id, role] of this.excluded)
      if (!ids.has(id) || this.roleOf(id) !== role) this.excluded.delete(id);
    for (const id of this.held.keys()) if (!ids.has(id)) this.held.delete(id);
  }

  private wanted() {
    const ids = this.channels
      .map((channel) => channel.id)
      .filter((id) => !this.excluded.has(id))
      .sort();
    const all = chunks(ids).flatMap((chunk) => this.expand(chunk));
    return new Map(all.map((chunk) => [keyOf(chunk), chunk]));
  }

  private expand(ids: readonly string[]): (readonly string[])[] {
    const split = this.splits.get(keyOf(ids));
    return split ? split.flatMap((part) => this.expand(part)) : [ids];
  }

  private open(key: string, ids: readonly string[]) {
    try {
      const sync = this.session.artifacts.sync({
        artifact: "current",
        kinds: [TASK_KIND],
        "#h": ids,
        "#type": [TASK_TYPE],
        ...(this.capped.has(key) ? { "#status": OPEN_STATUSES } : {}),
      });
      const stop = sync.subscribe(() => this.receive(key));
      this.views.set(key, { channels: ids, sync, stop });
    } catch {
      this.failure = "Too many live lists are open, so tasks can't be shown.";
    }
  }

  private close(key: string) {
    const view = this.views.get(key);
    if (!view) return;
    view.stop();
    view.sync.dispose();
    this.views.delete(key);
  }

  private receive(key: string) {
    const view = this.views.get(key);
    if (!view) return;
    const { status, events, error } = view.sync.snapshot();
    if (status === "restricted") return this.narrow(key, view.channels);
    const over = status === "error" && OVER_MAX.test(error ?? "");
    if (over && !this.capped.has(key)) return this.cap(key);
    // A view that starts again is empty until its next complete set.
    if (status === "live" || status === "stale")
      this.keep(view.channels, events);
    this.changed();
  }

  /** Narrows a restricted chunk down to the channel that refused it. */
  private narrow(key: string, ids: readonly string[]) {
    this.close(key);
    const [only] = ids;
    if (ids.length === 1 && only) {
      this.excluded.set(only, this.roleOf(only));
      this.held.delete(only);
      // Plan whole chunks again, now without it.
      this.splits.clear();
    } else this.splits.set(key, halves(ids));
    this.plan();
  }

  /** Reopens a chunk with only its open tasks. */
  private cap(key: string) {
    this.capped.add(key);
    this.close(key);
    this.plan();
  }

  private task(event: EventData): Task | null {
    let found = this.parsed.get(event);
    if (found === undefined) {
      found = taskOf(event) ?? null;
      this.parsed.set(event, found);
    }
    return found;
  }

  private keep(ids: readonly string[], events: readonly EventData[]) {
    const byChannel = new Map<string, Task[]>(ids.map((id) => [id, []]));
    for (const event of events) {
      const found = this.task(event);
      if (found) byChannel.get(found.channelId)?.push(found);
    }
    for (const [id, tasks] of byChannel) this.held.set(id, tasks);
  }
}
