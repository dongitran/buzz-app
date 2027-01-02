/** How loud the microphone is, measured on this device, so that the ring follows
 * the voice at once and not when the service reports it. */

/** About 30 times a second. */
const STEP_MS = 33;
/** A quiet voice still moves the ring; a loud one fills it. */
const FLOOR_DB = -50;
const CEILING_DB = -12;
const RISE = 0.75;
const FALL = 0.22;
/** Somebody speaks: above this for a fifth of a second, and until a second of
 * less. */
const SPEECH = 0.35;
const BEGINS = 6;
const ENDS = 30;

export type Meter = Readonly<{
  /** Measures this track from now on, muted or not. */
  follow(track: MediaStreamTrack): void;
  /** Each new level between 0 and 1, and nothing while it stays the same. */
  draw(drawn: (level: number) => void): void;
  speech(changed: (speaking: boolean) => void): void;
  /** Stops measuring. `farewell` first plays three falling notes: the call is
   * over and the person did not end it. */
  close(farewell: boolean): void;
}>;

/** E5, C5, G4: down, and done within 0.6 s. */
const NOTES_HZ = [659, 523, 392];
const NOTE_S = 0.2;

function fallingNotes(context: AudioContext): number {
  const volume = context.createGain();
  volume.gain.value = 0.12;
  volume.connect(context.destination);
  for (const [index, hertz] of NOTES_HZ.entries()) {
    const note = context.createOscillator();
    note.frequency.value = hertz;
    note.connect(volume);
    note.start(context.currentTime + index * NOTE_S);
    note.stop(context.currentTime + (index + 0.9) * NOTE_S);
  }
  return NOTES_HZ.length * NOTE_S;
}

export function levelOf(samples: Float32Array): number {
  const square = samples.reduce((sum, sample) => sum + sample * sample, 0);
  const decibels = 10 * Math.log10(square / samples.length + 1e-10);
  const level = (decibels - FLOOR_DB) / (CEILING_DB - FLOOR_DB);
  return Math.min(1, Math.max(0, level));
}

/** What the ring and the notice make of the levels, one after the other. */
export function follower(
  draw: (level: number) => void,
  speech: (speaking: boolean) => void,
): (measured: number) => void {
  let level = 0;
  let drawn = 0;
  let speaking = false;
  let against = 0;
  return (measured) => {
    level += (measured - level) * (measured > level ? RISE : FALL);
    const next = level < 0.02 ? 0 : Math.round(level * 50) / 50;
    if (next !== drawn) {
      drawn = next;
      draw(drawn);
    }
    against = level > SPEECH === speaking ? 0 : against + 1;
    if (against < (speaking ? ENDS : BEGINS)) return;
    against = 0;
    speaking = !speaking;
    speech(speaking);
  };
}

/** Call this inside a click: Safari starts no sound by itself. */
export function meter(): Meter {
  const context = new AudioContext();
  void context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  const samples = new Float32Array(analyser.fftSize);
  let source: MediaStreamAudioSourceNode | undefined;
  let copy: MediaStreamTrack | undefined;
  let draw = (_level: number) => {};
  let speech = (_speaking: boolean) => {};
  const measured = follower(
    (level) => draw(level),
    (speaking) => speech(speaking),
  );
  const timer = setInterval(() => {
    if (!source || document.visibilityState === "hidden") return;
    analyser.getFloatTimeDomainData(samples);
    measured(levelOf(samples));
  }, STEP_MS);
  const drop = () => {
    source?.disconnect();
    copy?.stop();
  };
  return {
    follow(track) {
      drop();
      // A copy hears on while the microphone is muted, so that talking then
      // can be told.
      copy = track.clone();
      copy.enabled = true;
      source = context.createMediaStreamSource(new MediaStream([copy]));
      source.connect(analyser);
    },
    draw: (drawn) => {
      draw = drawn;
    },
    speech: (changed) => {
      speech = changed;
    },
    close(farewell) {
      clearInterval(timer);
      drop();
      source = undefined;
      const lasts = farewell ? fallingNotes(context) : 0;
      setTimeout(() => void context.close(), lasts * 1000);
    },
  };
}
