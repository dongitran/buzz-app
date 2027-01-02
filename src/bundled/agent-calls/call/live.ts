/** LiveKit, as much of it as a call needs. The library is loaded when somebody
 * calls and never with the page. */
import type {
  DisconnectReason,
  Participant,
  RemoteParticipant,
  RemoteTrack,
  Room,
} from "livekit-client";
import { type Meter, meter } from "./level";
import { type Microphone, microphoneOf } from "./microphone";

/** Who somebody is in a room is `<pubkey>:<admission>`, new for every ticket. */
export const pubkeyOf = (identity: string): string =>
  identity.split(":")[0] ?? "";

export type Person = Readonly<{
  identity: string;
  you: boolean;
  speaking: boolean;
  muted: boolean;
  /** `lk.agent.state`, which only an agent has. */
  state: string | undefined;
}>;
/** Words as they are heard. A later one of the same segment replaces them. */
export type Heard = Readonly<{
  segment: string;
  identity: string;
  text: string;
  /** Nothing will be added to these words. */
  final: boolean;
}>;
export type Lost = "elsewhere" | "removed" | "deleted" | "lost";
export type RoomListener = Readonly<{
  people(people: readonly Person[]): void;
  /** A message on the agent's topic, with who sent it. */
  report(identity: string, text: string): void;
  caption(heard: Heard): void;
  /** Sound of this participant is arriving. */
  sound(identity: string): void;
  /** The agent takes the person's microphone in. */
  takenIn(): void;
  reconnecting(on: boolean): void;
  /** The browser refuses to play until the person asks for it. */
  blocked(blocked: boolean): void;
  closed(why: Lost): void;
}>;
export type { Microphone };
export type Speaker = Readonly<{ element: HTMLAudioElement }>;
export type Joined = Readonly<{
  /** Sends the microphone again, for an agent that did not take it in. */
  republish(): Promise<void>;
  /** Whether the sound of the agent is played. */
  setAudible(audible: boolean): void;
  ask(identity: string, method: string, payload: string): Promise<string>;
  play(): Promise<void>;
  leave(): Promise<void>;
}>;
export type Door = Readonly<{ url: string; token: string; agent: string }>;
export type Live = Readonly<{
  /** Must run inside the click that starts the call: browsers that refuse to
   * play by themselves let this one element play later. */
  speaker(): Speaker;
  /** Must run inside a click too, as `speaker`. */
  meter(): Meter;
  /** Loads what a call needs, so that the press does not wait for it. */
  prepare(): void;
  /** What the browser would answer to asking for the microphone, if it says. */
  permission(): Promise<PermissionState | undefined>;
  microphone(): Promise<Microphone>;
  connect(
    door: Door,
    microphone: Microphone,
    speaker: Speaker,
    listener: RoomListener,
  ): Promise<Joined>;
}>;

const REPORTS = "meeting.events";
const CAPTIONS = "lk.transcription";
const ANSWER_MS = 3_000;
/** A connection that got nowhere for so long is tried again. */
const SIGNAL_MS = 4_000;
/** A message that never ends must not hold back those after it. */
const MESSAGE_MS = 5_000;
const library = () => import("livekit-client");
type Library = Awaited<ReturnType<typeof library>>;

function speaker(): Speaker {
  const element = document.createElement("audio");
  element.autoplay = true;
  document.body.append(element);
  // Nothing to play yet; the call only has to happen inside the click.
  element.play()?.catch(() => {});
  return { element };
}

function prepare(): void {
  // Whoever calls learns of a failure then.
  library().catch(() => {});
}

async function permission(): Promise<PermissionState | undefined> {
  try {
    // The type of the browser's own names lacks this one.
    const name = "microphone" as PermissionName;
    return (await navigator.permissions.query({ name })).state;
  } catch {
    return undefined; // Firefox and older Safari don't know the name.
  }
}

async function microphone(): Promise<Microphone> {
  const { createLocalAudioTrack, TrackEvent } = await library();
  const track = await createLocalAudioTrack({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  });
  return microphoneOf(track, TrackEvent);
}

function lost(reason: DisconnectReason | undefined, known: Library): Lost {
  const reasons = known.DisconnectReason;
  if (reason === reasons.DUPLICATE_IDENTITY) return "elsewhere";
  if (reason === reasons.PARTICIPANT_REMOVED) return "removed";
  if (reason === reasons.ROOM_DELETED || reason === reasons.ROOM_CLOSED)
    return "deleted";
  return "lost";
}

/** The audio elements of the room; the agent's can be silenced. */
function player(door: Door, prepared: Speaker) {
  const playing = new Map<RemoteTrack, HTMLMediaElement>();
  const ofAgent = new Set<HTMLMediaElement>();
  let audible = true;
  let spare: HTMLAudioElement | undefined = prepared.element;
  return {
    add(track: RemoteTrack, who: RemoteParticipant) {
      const agent = pubkeyOf(who.identity) === door.agent;
      const element = (agent && spare) || document.createElement("audio");
      if (element === spare) spare = undefined;
      if (!element.isConnected) document.body.append(element);
      if (agent) ofAgent.add(element);
      element.muted = agent && !audible;
      playing.set(track, track.attach(element));
    },
    remove(track: RemoteTrack) {
      const element = playing.get(track);
      if (!element) return;
      track.detach(element);
      element.remove();
      playing.delete(track);
      ofAgent.delete(element);
    },
    setAudible(next: boolean) {
      audible = next;
      for (const element of ofAgent) element.muted = !next;
    },
    clear() {
      for (const track of [...playing.keys()]) this.remove(track);
      prepared.element.remove();
    },
  };
}

const person = (participant: Participant, room: Room): Person => ({
  identity: participant.identity,
  you: participant === room.localParticipant,
  speaking: participant.isSpeaking,
  muted: !participant.isMicrophoneEnabled,
  state: participant.attributes["lk.agent.state"],
});

/** The agent's messages, one after the other in the order it sent them. */
function readReports(room: Room, listener: RoomListener): void {
  let last = Promise.resolve();
  room.registerTextStreamHandler(REPORTS, (reader, who) => {
    const whole = Promise.race([
      reader.readAll(),
      new Promise<never>((_, reject) => setTimeout(reject, MESSAGE_MS)),
    ]);
    // A message that got lost is replaced by the next one.
    whole.catch(() => {});
    last = last.then(() =>
      whole.then(
        (text) => listener.report(who.identity, text),
        () => {},
      ),
    );
  });
}

function readCaptions(room: Room, listener: RoomListener): void {
  room.registerTextStreamHandler(CAPTIONS, async (reader, who) => {
    const segment = reader.info.attributes?.["lk.segment_id"] ?? reader.info.id;
    // The end of a stream may say that it was the last one of its words.
    const final = () =>
      reader.info.attributes?.["lk.transcription_final"] === "true";
    const heard = (text: string) =>
      listener.caption({
        segment,
        identity: who.identity,
        text,
        final: final(),
      });
    let text = "";
    try {
      for await (const chunk of reader) {
        text += chunk;
        heard(text);
      }
      if (text && final()) heard(text);
    } catch {
      // What was heard stays.
    }
  });
}

function watch(
  room: Room,
  known: Library,
  sounds: ReturnType<typeof player>,
  listener: RoomListener,
): void {
  const { RoomEvent, Track } = known;
  const people = () =>
    listener.people(
      [room.localParticipant, ...room.remoteParticipants.values()].map(
        (participant) => person(participant, room),
      ),
    );
  for (const event of [
    RoomEvent.Connected,
    RoomEvent.ParticipantConnected,
    RoomEvent.ParticipantDisconnected,
    RoomEvent.ActiveSpeakersChanged,
    RoomEvent.TrackPublished,
    RoomEvent.TrackMuted,
    RoomEvent.TrackUnmuted,
    RoomEvent.LocalTrackPublished,
    RoomEvent.ParticipantAttributesChanged,
  ] as const)
    room.on(event, people);
  room
    .on(RoomEvent.TrackSubscribed, (track, _publication, who) => {
      if (track.kind !== Track.Kind.Audio) return;
      sounds.add(track, who);
      listener.sound(who.identity);
    })
    .on(RoomEvent.TrackUnsubscribed, (track) => sounds.remove(track))
    .on(RoomEvent.Reconnecting, () => listener.reconnecting(true))
    .on(RoomEvent.SignalReconnecting, () => listener.reconnecting(true))
    .on(RoomEvent.Reconnected, () => {
      listener.reconnecting(false);
      people();
    })
    .on(RoomEvent.AudioPlaybackStatusChanged, () =>
      listener.blocked(!room.canPlaybackAudio),
    );
  // Asked of the participant: the room drops this one while it still connects,
  // and a track that was published before can be taken in by then.
  room.localParticipant.on(known.ParticipantEvent.LocalTrackSubscribed, () =>
    listener.takenIn(),
  );
}

/** Connects and publishes the microphone, or leaves nothing behind. The track
 * goes along with the connection, with what was said until then. */
async function enter(
  room: Room,
  door: Door,
  mic: Microphone,
  known: Library,
): Promise<void> {
  const keeps = mic.keeps();
  const published = room.localParticipant.publishTrack(mic.track, {
    source: known.Track.Source.Microphone,
    preConnectBuffer: keeps > 0,
  });
  // A connection that would outlast the recording is given up.
  const patience =
    keeps > 0
      ? setTimeout(() => void room.disconnect(false), keeps)
      : undefined;
  try {
    await Promise.all([
      published,
      room.connect(door.url, door.token, { websocketTimeout: SIGNAL_MS }),
    ]);
  } catch (error) {
    // The microphone stays open: a new ticket may let us in.
    await room.disconnect(false);
    throw error;
  } finally {
    clearTimeout(patience);
  }
}

async function connect(
  door: Door,
  mic: Microphone,
  prepared: Speaker,
  listener: RoomListener,
): Promise<Joined> {
  const known = await library();
  const room = new known.Room();
  const sounds = player(door, prepared);
  readReports(room, listener);
  readCaptions(room, listener);
  watch(room, known, sounds, listener);
  await enter(room, door, mic, known);
  // Only now: a connection that never came up has not been lost.
  const closed = (reason: DisconnectReason | undefined) => {
    sounds.clear();
    listener.closed(lost(reason, known));
  };
  room.on(known.RoomEvent.Disconnected, closed);
  return {
    async republish() {
      await room.localParticipant.unpublishTrack(mic.track, false);
      await room.localParticipant.publishTrack(mic.track, {
        source: known.Track.Source.Microphone,
      });
    },
    setAudible: (audible) => sounds.setAudible(audible),
    ask: (identity, method, payload) =>
      room.localParticipant.performRpc({
        destinationIdentity: identity,
        method,
        payload,
        responseTimeout: ANSWER_MS,
      }),
    play: () => room.startAudio(),
    async leave() {
      room.off(known.RoomEvent.Disconnected, closed);
      sounds.clear();
      await room.disconnect();
    },
  };
}

export const liveKit: Live = {
  speaker,
  meter,
  prepare,
  permission,
  microphone,
  connect,
};
