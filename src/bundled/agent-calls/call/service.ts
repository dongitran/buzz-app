/** The one call of this page. It belongs to the plugin and not to the panel, so
 * closing the panel or reading another channel does not end it. */
import {
  type BoardShown,
  placesOf,
} from "../../../features/agent-calls/contracts";
import { keepAwake } from "./awake";
import { applyReport, NO_REPORTS, readReport } from "./events";
import type { Agent, Answer, Ticket } from "./host";
import { droppedWords, LEFT_MS, newest, withoutLeft } from "./leftOut";
import type { Meter } from "./level";
import {
  type Heard,
  type Joined,
  type Live,
  type Lost,
  type Microphone,
  type Person,
  pubkeyOf,
  type RoomListener,
  type Speaker,
} from "./live";
import type { Held } from "./microphone";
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
/** By then the agent should have taken the microphone in. */
const TAKEN_IN_MS = 5_000;
/** How long a word about words that are gone stays. */
const GONE_MS = 4_000;
const TRIES = 3;
/** A recording with less time left than this is begun anew before a try. */
const LEAST_KEPT_MS = 3_000;
/** How long a ticket opens the door: what it was made at, by its deadline. */
const TICKET_S = 120;
const ELSEWHERE = "You joined from another tab or device.";
const NO_CONNECTION =
  "The call couldn't connect. Check your network, then press Call again.";

type Ask = (relay: string, channel: string, agent?: string) => Promise<Answer>;

export class Calls {
  private state: CallState = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly drawers = new Set<(level: number) => void>();
  /** Moves on whenever a call starts or ends, so that what an earlier one
   * still delivers is thrown away. */
  private attempt = 0;
  /** The agent that a ticket is asked for by name. A service with one agent in
   * a channel refuses the field, so it is set only where there are several. */
  private named: string | undefined;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private joined: Joined | undefined;
  private microphone: Microphone | undefined;
  private media: MediaStreamTrack | undefined;
  private meter: Meter | undefined;
  private speaker: Speaker | undefined;
  private allowSleep: (() => void) | undefined;
  private online = true;
  /** Presses of Mute that the microphone has not carried out yet. */
  private switching = 0;
  private readonly dropped = droppedWords();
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

  /** How loud the person is, between 0 and 1, about 30 times a second while
   * it changes. Not part of the state: nothing is to render for it. */
  readonly onLevel = (draw: (level: number) => void): (() => void) => {
    this.drawers.add(draw);
    return () => this.drawers.delete(draw);
  };

  private set(patch: Partial<CallState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private later(after: number, then: () => void): void {
    this.timers.push(setTimeout(then, after));
  }

  /** Loads what a call needs, before somebody presses. */
  prepare(): void {
    this.live.prepare();
  }

  networkIs(online: boolean): void {
    this.online = online;
    this.set({ online });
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
    this.meter = this.newMeter();
    this.set({
      ...IDLE,
      online: this.online,
      phase: "joining",
      where,
      step: "microphone",
    });
    this.later(SLOW_MS, () => this.set({ slow: true }));
    void this.start(attempt, where, speaker);
  }

  private newMeter(): Meter {
    const meter = this.live.meter();
    meter.draw((level) => {
      for (const draw of this.drawers) draw(level);
    });
    meter.speech((speaking) =>
      this.set({ talkingMuted: speaking && this.state.muted }),
    );
    return meter;
  }

  private async start(
    attempt: number,
    where: Where,
    speaker: Speaker,
  ): Promise<void> {
    const permission = this.live.permission();
    const wanted = this.live.microphone();
    // With permission already there, the door is asked for while the
    // microphone opens. Not while the person reads the browser's question: a
    // ticket opens the room of the agent.
    const early = permission.then((state) => {
      if (attempt !== this.attempt) return undefined;
      if (state === "prompt") this.set({ asking: true });
      return state === "granted" ? this.ticket(where) : undefined;
    });
    let microphone: Microphone;
    try {
      microphone = await wanted;
    } catch (error) {
      const reason = error instanceof Error ? error.name : "";
      if (attempt === this.attempt)
        this.finish("failed", microphoneWords(reason));
      return;
    }
    if (attempt !== this.attempt) return microphone.stop();
    this.hold(attempt, microphone);
    await this.enter(attempt, where, microphone, speaker, await early);
  }

  /** Takes over the microphone, and keeps what is said from now on. */
  private hold(attempt: number, microphone: Microphone): void {
    this.microphone = microphone;
    // What was pressed while it opened counts.
    if (this.state.muted) void this.switchMicrophone(true);
    microphone.record();
    this.set({
      step: "service",
      asking: false,
      recording: microphone.keeps() > 0,
    });
    microphone.watch((held) => {
      if (attempt === this.attempt) this.heldBy(held);
    });
  }

  private heldBy({ muted, taken, media }: Held): void {
    if (media !== this.media) {
      this.media = media;
      this.meter?.follow(media);
    }
    // Muted without being asked: the microphone is gone, and none took its
    // place.
    const lost = muted && !this.state.muted && !this.switching;
    this.set({ taken, ...(lost && { muted: true, micLost: true }) });
  }

  private ticket(where: Where): Promise<Answer> {
    return this.ask(where.relay, where.channelId, this.named).catch(
      () => ({ ok: false, error: "offline" }) as const,
    );
  }

  /** A ticket that is refused at the door gets another try, with a new one. */
  private async enter(
    attempt: number,
    where: Where,
    microphone: Microphone,
    speaker: Speaker,
    early: Answer | undefined,
  ): Promise<void> {
    for (let turn = 0; turn < TRIES; turn++) {
      const answer = (turn === 0 && early) || (await this.ticket(where));
      if (attempt !== this.attempt) return;
      if (!answer.ok) return this.refused(where, answer.error);
      // Nobody may end up talking with another agent than the one they called.
      if (answer.agent.pubkey !== where.agent.pubkey)
        return this.refused(where, "no_agent_here");
      this.keep(microphone, turn);
      if (await this.goIn(attempt, answer, microphone, speaker)) return;
    }
    this.finish("failed", NO_CONNECTION);
  }

  /** Whether nothing is left to try: the call is entered, or no longer wanted. */
  private async goIn(
    attempt: number,
    ticket: Ticket,
    microphone: Microphone,
    speaker: Speaker,
  ): Promise<boolean> {
    try {
      const joined = await this.live.connect(
        { url: ticket.url, token: ticket.token, agent: ticket.agent.pubkey },
        microphone,
        speaker,
        this.listenerFor(attempt, ticket.agent),
      );
      if (attempt !== this.attempt) void joined.leave();
      else this.entered(ticket, joined);
      return true;
    } catch {
      return attempt !== this.attempt;
    }
  }

  /** The last try waits as long as the library does, and keeps nothing. */
  private keep(microphone: Microphone, turn: number): void {
    if (turn === TRIES - 1) microphone.discard();
    else if (microphone.keeps() < LEAST_KEPT_MS) microphone.record();
    this.set({ recording: microphone.keeps() > 0 });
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
    this.later(TAKEN_IN_MS, () => this.sendAgain(joined));
  }

  /** The agent has not taken the microphone in: say so, and try once more. */
  private sendAgain(joined: Joined): void {
    if (joined !== this.joined || this.state.takenIn) return;
    this.set({ unheard: true, recording: false });
    void joined.republish().catch(() => {});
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
      caption: current((heard: Heard) => {
        if (this.dropped.has(heard)) return;
        this.set({ captions: upsert(this.state.captions, heard) });
      }),
      takenIn: () => {
        if (attempt === this.attempt)
          this.set({ takenIn: true, unheard: false, recording: false });
      },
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
    if (report.type === "left_out") {
      this.leftOut(report.id, report.text);
      return;
    }
    if (report.type !== "out") {
      this.set({ reports: applyReport(this.state.reports, report) });
      return;
    }
    const banned = report.why === "not_allowed";
    this.finish(
      "over",
      banned ? "You're no longer allowed in this call." : ELSEWHERE,
      banned,
    );
  }

  /** The words were not taken as meant for the agent: their caption goes, and
   * with words, they can be asked for a while. */
  private leftOut(id: string, text: string): void {
    const { where, captions } = this.state;
    if (!where) return;
    const cut = withoutLeft(captions, where.viewer, where.agent.pubkey, text);
    this.dropped.add(cut.dropped, captions, text);
    if (!text || !id) {
      this.set({ captions: cut.captions });
      return;
    }
    const leftOut = newest(this.state.leftOut, { id, text });
    this.set({ captions: cut.captions, leftOut });
    this.later(LEFT_MS, () => this.forget(id));
  }

  private forget(id: string): void {
    this.set({ leftOut: this.state.leftOut.filter((left) => left.id !== id) });
  }

  /** Asks words that were left out, and shows them as what the person said. */
  async askAnyway(id: string): Promise<void> {
    const left = this.state.leftOut.find((item) => item.id === id);
    const identity = this.state.ticket?.identity;
    if (!left || !identity) return;
    const payload = JSON.stringify({ id });
    const answer = await this.tell("meeting.ask_anyway", payload).catch(
      () => undefined,
    );
    // Still here: the call did not change while the service answered.
    if (identity !== this.state.ticket?.identity) return;
    if (answer === "ok") {
      this.forget(id);
      const asked = { segment: `asked-${id}`, identity, text: left.text };
      this.set({
        captions: upsert(this.state.captions, { ...asked, final: true }),
      });
    } else if (answer === "gone") {
      const leftOut = this.state.leftOut.map((item) =>
        item.id === id ? { ...item, gone: true } : item,
      );
      this.set({ leftOut });
      this.later(GONE_MS, () => this.forget(id));
    }
  }

  private closed(why: Lost): void {
    const because = this.state.reports.ending?.why ?? "";
    const words: Record<Lost, string> = {
      elsewhere: ELSEWHERE,
      removed: "You were removed from the call.",
      deleted: endingReason(because),
      lost: "The connection to the call was lost.",
    };
    this.finish("over", words[why], why !== "elsewhere");
  }

  leave(): void {
    if (isOn(this.state)) this.finish("over", "You left the call.");
  }

  /** A call belongs to the account that started it. */
  accountIs(viewer: string | undefined): void {
    const owner = this.state.where?.viewer;
    if (!viewer || !owner || viewer === owner) return;
    this.release();
    this.set({ ...IDLE, online: this.online });
  }

  /** `unasked`: the person did not end it, so it is said in sound as well,
   * unless they want none. */
  private finish(
    phase: "over" | "failed",
    message: string,
    unasked = false,
  ): void {
    const { where, captions, silenced, ticket, reports } = this.state;
    this.release(unasked && !silenced);
    // The way to what came out of the call stays: its card and its boards.
    const { card, board } = reports;
    this.set({
      ...IDLE,
      online: this.online,
      phase,
      where,
      message,
      captions,
      ticket,
      reports: { ...NO_REPORTS, card, board },
    });
  }

  private release(farewell = false): void {
    this.attempt++;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
    this.told.clear();
    this.dropped.clear();
    void this.joined?.leave();
    this.joined = undefined;
    this.microphone?.stop();
    this.microphone = undefined;
    this.media = undefined;
    this.meter?.close(farewell);
    this.meter = undefined;
    this.speaker?.element.remove();
    this.speaker = undefined;
    this.allowSleep?.();
    this.allowSleep = undefined;
  }

  /** Works from the first moment of a call: what is pressed while it connects
   * holds for the microphone once it is there. */
  async toggleMute(): Promise<void> {
    if (!isOn(this.state)) return;
    const muted = !this.state.muted;
    this.set({ muted, micLost: false, talkingMuted: false });
    await this.switchMicrophone(muted);
  }

  private async switchMicrophone(muted: boolean): Promise<void> {
    const microphone = this.microphone;
    if (!microphone) return;
    this.switching++;
    try {
      await microphone.setMuted(muted);
    } catch {
      if (microphone === this.microphone)
        this.set({ muted: !muted, micLost: !muted });
    } finally {
      this.switching--;
    }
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
