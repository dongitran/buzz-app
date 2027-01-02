/** The one call of this page. It belongs to the plugin and not to the panel, so
 * closing the panel or reading another channel does not end it. */
import {
  type BoardShown,
  placesOf,
} from "../../../features/agent-calls/contracts";
import { keepAwake } from "./awake";
import { applyReport, readReport } from "./events";
import type { Agent, Answer, Ticket } from "./host";
import {
  type Joined,
  type Live,
  type Lost,
  type Microphone,
  type Person,
  pubkeyOf,
  type RoomListener,
  type Speaker,
} from "./live";
import {
  agentIn,
  IDLE,
  isOn,
  isWith,
  upsert,
  type CallState,
  type Where,
} from "./state";
import { endingReason, microphoneWords, refusalWords } from "./words";

/** From then on, say what the call is waiting for. */
const SLOW_MS = 2_500;
/** From then on, say that nothing of the agent can be heard. */
const SILENT_MS = 3_000;
/** How long a ticket opens the door: what it was made at, by its deadline. */
const TICKET_S = 120;
const ELSEWHERE = "You joined from another tab or device.";
const NO_CONNECTION =
  "The call couldn't connect. Check your network, then press Call again.";

type Ask = (relay: string, channel: string, agent?: string) => Promise<Answer>;

export class Calls {
  private state: CallState = IDLE;
  private readonly listeners = new Set<() => void>();
  /** Moves on whenever a call starts or ends, so that what an earlier one
   * still delivers is thrown away. */
  private attempt = 0;
  /** The agent that a ticket is asked for by name. A service with one agent in
   * a channel refuses the field, so it is set only where there are several. */
  private named: string | undefined;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private joined: Joined | undefined;
  private microphone: Microphone | undefined;
  private speaker: Speaker | undefined;
  private allowSleep: (() => void) | undefined;
  /** The revisions of the board that the agent has already been told about. */
  private readonly told = new Set<number>();

  constructor(
    private readonly live: Live,
    private readonly ask: Ask,
    private readonly now = () => Date.now(),
  ) {}

  readonly snapshot = (): CallState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<CallState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private later(after: number, then: () => void): void {
    this.timers.push(setTimeout(then, after));
  }

  /** Call this inside the click: the browser then lets the call be heard. A
   * second press while the same call starts or goes on changes nothing; a call
   * with another agent, in this channel too, replaces it. */
  join(where: Where): void {
    if (isOn(this.state) && isWith(this.state, where)) return;
    this.release();
    const several = placesOf(where.relay, where.channelId).length > 1;
    this.named = several ? where.agent.pubkey : undefined;
    const attempt = this.attempt;
    const speaker = this.live.speaker();
    this.speaker = speaker;
    this.set({ ...IDLE, phase: "joining", where, step: "microphone" });
    this.later(SLOW_MS, () => this.set({ slow: true }));
    void this.start(attempt, where, speaker);
  }

  private async start(
    attempt: number,
    where: Where,
    speaker: Speaker,
  ): Promise<void> {
    let microphone: Microphone;
    try {
      microphone = await this.live.microphone();
    } catch (error) {
      const reason = error instanceof Error ? error.name : "";
      if (attempt === this.attempt)
        this.finish("failed", microphoneWords(reason));
      return;
    }
    if (attempt !== this.attempt) return microphone.stop();
    this.microphone = microphone;
    this.set({ step: "service" });
    await this.enter(attempt, where, microphone, speaker);
  }

  /** A ticket that is refused at the door gets one more try, with a new one. */
  private async enter(
    attempt: number,
    where: Where,
    microphone: Microphone,
    speaker: Speaker,
  ): Promise<void> {
    for (let turn = 0; turn < 2; turn++) {
      const answer = await this.ask(
        where.relay,
        where.channelId,
        this.named,
      ).catch(() => ({ ok: false, error: "offline" }) as const);
      if (attempt !== this.attempt) return;
      if (!answer.ok) return this.refused(where, answer.error);
      // Nobody may end up talking with another agent than the one they called.
      if (answer.agent.pubkey !== where.agent.pubkey)
        return this.refused(where, "no_agent_here");
      try {
        const joined = await this.live.connect(
          { url: answer.url, token: answer.token, agent: answer.agent.pubkey },
          microphone,
          speaker,
          this.listenerFor(attempt, answer.agent),
        );
        if (attempt !== this.attempt) return void joined.leave();
        return this.entered(answer, joined);
      } catch {
        if (attempt !== this.attempt) return;
      }
    }
    this.finish("failed", NO_CONNECTION);
  }

  private refused(where: Where, code: string): void {
    this.finish("failed", refusalWords(code, where.agent.name));
  }

  private entered(ticket: Ticket, joined: Joined): void {
    this.joined = joined;
    this.allowSleep = keepAwake();
    // The clock of this device may differ from that of the service: count from
    // how old the call was when the ticket was made.
    const age = Math.max(0, ticket.deadline - TICKET_S - ticket.started);
    this.set({
      phase: "live",
      ticket,
      since: this.now() - age * 1000,
      step: undefined,
      slow: false,
    });
    joined.setAudible(this.audible());
    this.later(SILENT_MS, () => this.set({ late: true }));
  }

  private listenerFor(attempt: number, agent: Agent): RoomListener {
    const current =
      <T>(then: (value: T) => void) =>
      (value: T): void => {
        if (attempt === this.attempt) then(value);
      };
    const isAgent = (identity: string) => pubkeyOf(identity) === agent.pubkey;
    return {
      people: current((people: readonly Person[]) => this.people(people)),
      report: (identity, text) => {
        // Anybody in the room can send on this topic; only the agent counts.
        if (attempt === this.attempt && isAgent(identity)) this.report(text);
      },
      caption: current((heard) =>
        this.set({ captions: upsert(this.state.captions, heard) }),
      ),
      sound: current((identity: string) => {
        if (isAgent(identity)) this.set({ heard: true });
      }),
      reconnecting: current((reconnecting: boolean) =>
        this.set({ reconnecting }),
      ),
      blocked: current((blocked: boolean) => this.set({ blocked })),
      closed: current((why: Lost) => this.closed(why)),
    };
  }

  private people(people: readonly Person[]): void {
    const agent = this.state.where?.agent.pubkey;
    const before = agentIn(this.state.people, agent)?.state;
    const after = agentIn(people, agent)?.state;
    this.set({ people });
    // The interrupted answer is over once the agent listens or thinks again.
    // Pressed while it listened, the next answer may start without either.
    const moved = after !== before;
    const over =
      before === "listening" || after === "listening" || after === "thinking";
    if (this.state.interrupted && moved && over) this.resume();
  }

  private report(text: string): void {
    const report = readReport(text);
    if (!report) return;
    if (report.type !== "out") {
      this.set({ reports: applyReport(this.state.reports, report) });
      return;
    }
    const banned = report.why === "not_allowed";
    this.finish(
      "over",
      banned ? "You're no longer allowed in this call." : ELSEWHERE,
    );
  }

  private closed(why: Lost): void {
    const because = this.state.reports.ending?.why ?? "";
    const words: Record<Lost, string> = {
      elsewhere: ELSEWHERE,
      removed: "You were removed from the call.",
      deleted: endingReason(because),
      lost: "The connection to the call was lost.",
    };
    this.finish("over", words[why]);
  }

  leave(): void {
    if (isOn(this.state)) this.finish("over", "You left the call.");
  }

  /** A call belongs to the account that started it. */
  accountIs(viewer: string | undefined): void {
    const owner = this.state.where?.viewer;
    if (!viewer || !owner || viewer === owner) return;
    this.release();
    this.set(IDLE);
  }

  private finish(phase: "over" | "failed", message: string): void {
    const { where, captions } = this.state;
    this.release();
    this.set({ ...IDLE, phase, where, message, captions });
  }

  private release(): void {
    this.attempt++;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    this.told.clear();
    void this.joined?.leave();
    this.joined = undefined;
    this.microphone?.stop();
    this.microphone = undefined;
    this.speaker?.element.remove();
    this.speaker = undefined;
    this.allowSleep?.();
    this.allowSleep = undefined;
  }

  async toggleMute(): Promise<void> {
    const joined = this.joined;
    if (!joined) return;
    const muted = !this.state.muted;
    this.set({ muted });
    await joined.setMuted(muted).catch(() => {
      if (joined === this.joined) this.set({ muted: !muted });
    });
  }

  private audible(): boolean {
    return !this.state.silenced && !this.state.interrupted;
  }

  private resume(): void {
    this.set({ interrupted: false });
    this.joined?.setAudible(this.audible());
  }

  /** Stops this answer. The sound stops at once, before the agent agrees. */
  async interrupt(): Promise<void> {
    if (!this.joined) return;
    this.set({ interrupted: true });
    this.joined.setAudible(false);
    await this.tell("meeting.stop", "").catch(() => this.resume());
  }

  async toggleSilence(): Promise<void> {
    if (!this.joined) return;
    const silenced = !this.state.silenced;
    this.set({ silenced });
    this.joined.setAudible(this.audible());
    // The sound stays off on this device even if the agent never hears of it.
    await this.tell("meeting.silence", JSON.stringify({ on: silenced })).catch(
      () => {},
    );
  }

  async play(): Promise<void> {
    await this.joined?.play().then(
      () => this.set({ blocked: false }),
      () => this.set({ blocked: true }),
    );
  }

  /** What one drawing of the board became, once for each revision. */
  shown(result: BoardShown): void {
    if (!this.joined || this.told.has(result.rev)) return;
    this.told.add(result.rev);
    const { rev, ok, places, error } = result;
    const said = {
      rev,
      ok,
      ...(places && { places: places.slice(0, 200) }),
      ...(error !== undefined && { error: error.slice(0, 300) }),
    };
    // A report that gets lost only makes the agent guess.
    void this.tell("meeting.shown", JSON.stringify(said)).catch(() => {});
  }

  private tell(method: string, payload: string): Promise<string> {
    const agent = agentIn(this.state.people, this.state.where?.agent.pubkey);
    if (!this.joined || !agent)
      return Promise.reject(new Error("The agent is not in the call"));
    return this.joined.ask(agent.identity, method, payload);
  }
}
