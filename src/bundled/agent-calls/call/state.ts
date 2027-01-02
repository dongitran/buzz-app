/** What the page knows about its call, and what can be read from it. */
import type { RelaySnapshot } from "../../../features/relay/service";
import type { Agent, Ticket } from "./host";
import { NO_REPORTS, type Reports } from "./events";
import type { LeftOut } from "./leftOut";
import { type Heard, type Person, pubkeyOf } from "./live";
import { activityWords } from "./words";

export type Where = Readonly<{
  viewer: string;
  relay: string;
  channelId: string;
  channelName: string;
  agent: Agent;
}>;
export type Phase = "idle" | "joining" | "live" | "over" | "failed";

/** What calling this agent from the community that is open would call. */
export function whereOf(
  connection: RelaySnapshot,
  channelId: string,
  channelName: string | undefined,
  agent: Agent,
): Where | undefined {
  const { origin, viewer, session } = connection;
  if (!origin || !viewer) return undefined;
  const name =
    channelName ??
    session.channels.list().channels.find((item) => item.id === channelId)
      ?.name ??
    "";
  return { viewer, relay: origin, channelId, channelName: name, agent };
}

export type CallState = Readonly<{
  phase: Phase;
  where: Where | undefined;
  /** Why the call is over or did not start, in words. */
  message: string | undefined;
  /** What joining waits for, and whether that takes longer than a moment. */
  step: "microphone" | "service" | undefined;
  slow: boolean;
  /** The browser is asking the person whether it may use the microphone. */
  asking: boolean;
  /** Whether the browser says that there is a network. */
  online: boolean;
  /** What is said is being kept until the agent can take it in. */
  recording: boolean;
  /** LiveKit says that the agent takes the microphone in, or it has taken
   * longer than that should. */
  takenIn: boolean;
  unheard: boolean;
  /** Something else holds the microphone: another tab or app, a phone call. */
  taken: boolean;
  /** The microphone stopped and none could be started in its place. */
  micLost: boolean;
  /** The person talks while the microphone is off. */
  talkingMuted: boolean;
  leftOut: readonly LeftOut[];
  ticket: Ticket | undefined;
  /** When the call began, by the clock of this device, in milliseconds. */
  since: number;
  people: readonly Person[];
  captions: readonly Heard[];
  reports: Reports;
  muted: boolean;
  silenced: boolean;
  /** The current answer is stopped, and the agent has not moved on yet. */
  interrupted: boolean;
  reconnecting: boolean;
  blocked: boolean;
  /** Sound of the agent has arrived, and whether it is time to expect it. */
  heard: boolean;
  late: boolean;
}>;

export const IDLE: CallState = {
  phase: "idle",
  where: undefined,
  message: undefined,
  step: undefined,
  slow: false,
  asking: false,
  online: true,
  recording: false,
  takenIn: false,
  unheard: false,
  taken: false,
  micLost: false,
  talkingMuted: false,
  leftOut: [],
  ticket: undefined,
  since: 0,
  people: [],
  captions: [],
  reports: NO_REPORTS,
  muted: false,
  silenced: false,
  interrupted: false,
  reconnecting: false,
  blocked: false,
  heard: false,
  late: false,
};

/** Older captions are dropped: a call can go on for an hour. */
const KEPT = 200;

export function upsert(
  captions: readonly Heard[],
  heard: Heard,
): readonly Heard[] {
  const at = captions.findIndex((item) => item.segment === heard.segment);
  if (at < 0) return [...captions, heard].slice(-KEPT);
  return captions.map((item, index) => (index === at ? heard : item));
}

export const agentIn = (
  people: readonly Person[],
  agent: string | undefined,
): Person | undefined =>
  people.find((person) => !person.you && pubkeyOf(person.identity) === agent);

/** Whether the call is starting or going on. */
export const isOn = (state: CallState): boolean =>
  state.phase === "joining" || state.phase === "live";

/** Whether the call is this channel's. */
export const isHere = (
  state: CallState,
  relay: string | undefined,
  channelId: string,
): boolean =>
  state.where?.relay === relay && state.where?.channelId === channelId;

/** Whether the call is with this agent in this channel. */
export const isWith = (state: CallState, where: Where): boolean =>
  isHere(state, where.relay, where.channelId) &&
  state.where?.agent.pubkey === where.agent.pubkey;

/** What the agent is busy with, if with anything: that can be interrupted. */
export function atWork(state: CallState): "thinking" | "speaking" | undefined {
  if (state.phase !== "live" || state.interrupted) return undefined;
  const doing = agentIn(state.people, state.where?.agent.pubkey)?.state;
  return doing === "thinking" || doing === "speaking" ? doing : undefined;
}

/** The one line that says what the agent does, while a call is on: the first
 * thing of this order that is true. */
export function statusOf(state: CallState): string {
  const name = state.where?.agent.name ?? "The agent";
  if (!state.online) return "You're offline";
  if (state.reconnecting) return "Connection lost, trying again…";
  const doing = agentIn(state.people, state.where?.agent.pubkey)?.state;
  const there = state.phase === "live" && state.takenIn;
  if (!there || !doing || doing === "initializing")
    return state.recording && !state.muted && !state.taken
      ? "Go ahead and talk, connecting…"
      : "Connecting…";
  if (state.taken) return "Another app or tab is using your microphone";
  return (
    answering(state, name, doing) ??
    (state.silenced
      ? `${name} is silent`
      : state.muted
        ? "You're muted"
        : `${name} is listening`)
  );
}

/** What the agent is doing about an answer, unless it was stopped. */
function answering(
  state: CallState,
  name: string,
  doing: string,
): string | undefined {
  if (state.interrupted) return undefined;
  const { activity, kind } = state.reports;
  if (activity) return activityWords(kind, name) ?? activity;
  // A silenced agent writes its answer, and nobody hears it speak.
  if (doing === "speaking" && !state.silenced) return `${name} is speaking`;
  if (doing === "thinking") return `${name} is thinking`;
  return undefined;
}
