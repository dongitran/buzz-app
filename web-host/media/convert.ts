/** What the desktop does with ffmpeg (src-tauri/src/relay/media_preparation.rs),
 * done with the browser's codecs: audio and video become an MP4 the relay
 * takes, without the source's metadata, and HEIC becomes JPEG. */
import {
  ALL_FORMATS,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_LOW,
} from "mediabunny";

export type Preparation = "voice" | "video" | "image";

const AUDIO_BITRATE = 128_000;
const SAMPLE_RATE = 48_000;

function mp4() {
  const target = new BufferTarget();
  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  return { target, output: new Output({ format, target }) };
}

function finished(target: BufferTarget): Blob {
  if (!target.buffer) throw new Error("Nothing was converted");
  return new Blob([target.buffer], { type: "video/mp4" });
}

/** The relay accepts video/mp4 only, so audio gets the blank 16×16, one frame a
 * second track native draws, ending with the audio. */
async function audioToMp4(source: Blob, signal: AbortSignal): Promise<Blob> {
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await decoder.decodeAudioData(await source.arrayBuffer());
  const canvas = new OffscreenCanvas(16, 16);
  canvas.getContext("2d")?.fillRect(0, 0, 16, 16);
  const { target, output } = mp4();
  const video = new CanvasSource(canvas, {
    codec: "avc",
    bitrate: QUALITY_LOW,
  });
  const sound = new AudioBufferSource({
    codec: "aac",
    bitrate: AUDIO_BITRATE,
  });
  output.addVideoTrack(video, { frameRate: 1 });
  output.addAudioTrack(sound);
  await output.start();
  await sound.add(audio);
  for (let at = 0; at < audio.duration; at++) {
    signal.throwIfAborted();
    await video.add(at, Math.min(1, audio.duration - at));
  }
  await output.finalize();
  return finished(target);
}

/** Native's bound: at most 3840 on the long side and 2160 on the short one,
 * both even, as H.264 needs. Nothing when the picture already fits. */
export function videoSize(
  width: number,
  height: number,
): { width: number; height: number; fit: "fill" } | undefined {
  const factor = Math.min(
    3840 / Math.max(width, height),
    2160 / Math.min(width, height),
  );
  const even = (side: number) =>
    factor < 1 ? Math.round((side * factor) / 2) * 2 : Math.ceil(side / 2) * 2;
  const next = { width: even(width), height: even(height) };
  if (next.width === width && next.height === height) return undefined;
  return { ...next, fit: "fill" };
}

/** Copies H.264 and AAC as they are, and re-encodes anything else. */
async function videoToMp4(source: Blob, signal: AbortSignal): Promise<Blob> {
  const input = new Input({
    source: new BlobSource(source),
    formats: ALL_FORMATS,
  });
  const { target, output } = mp4();
  const conversion = await Conversion.init({
    input,
    output,
    tracks: "primary",
    video: async (track) => ({
      codec: "avc",
      ...videoSize(
        await track.getDisplayWidth(),
        await track.getDisplayHeight(),
      ),
    }),
    audio: { codec: "aac" },
    // Where and when a video was taken stays with the person.
    tags: {},
  });
  const lost = conversion.discardedTracks.some(
    ({ track }) => track.type === "video",
  );
  if (!conversion.isValid || lost) throw new Error("Can't convert this video");
  const cancel = () => void conversion.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await conversion.execute();
  } finally {
    signal.removeEventListener("abort", cancel);
  }
  return finished(target);
}

/** Only browsers that decode HEIC (Safari) can do this. */
async function imageToJpeg(source: Blob): Promise<Blob> {
  const image = await createImageBitmap(source);
  const canvas = new OffscreenCanvas(image.width, image.height);
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 });
}

export function convert(
  kind: Preparation,
  source: Blob,
  signal: AbortSignal,
): Promise<Blob> {
  if (kind === "voice") return audioToMp4(source, signal);
  if (kind === "video") return videoToMp4(source, signal);
  return imageToJpeg(source);
}
