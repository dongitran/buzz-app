/** Words that were heard and not taken as meant for the agent. Their caption
 * goes away, and for as long as the service keeps them they can be asked after
 * all. */
import { type Heard, pubkeyOf } from "./live";

/** As long as the service remembers them. */
export const LEFT_MS = 120_000;
/** More would push the conversation out of sight. */
const SHOWN = 2;

export type LeftOut = Readonly<{
  id: string;
  text: string;
  /** The service no longer has them. */
  gone?: boolean;
}>;

export const newest = (
  list: readonly LeftOut[],
  left: LeftOut,
): readonly LeftOut[] => [...list, left].slice(-SHOWN);

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Whether `heard` is a part of the words that were left out. */
export const partOf = (left: string, heard: string): boolean =>
  ` ${plain(left)} `.includes(` ${plain(heard)} `);

/** The captions without those of the words that were left out: the person's
 * unfinished one, and the finished ones since the agent last spoke that the
 * words are made of. Says which segments went. */
export function withoutLeft(
  captions: readonly Heard[],
  person: string,
  agent: string,
  text: string,
): { captions: readonly Heard[]; dropped: readonly string[] } {
  const dropped: string[] = [];
  let since = true;
  for (let at = captions.length - 1; at >= 0; at--) {
    const heard = captions[at];
    if (!heard) continue;
    const who = pubkeyOf(heard.identity);
    if (who === agent) since = false;
    if (who !== person) continue;
    if (!heard.final) dropped.push(heard.segment);
    else if (since && text && partOf(text, heard.text))
      dropped.push(heard.segment);
    else since = false;
  }
  return {
    captions: captions.filter((heard) => !dropped.includes(heard.segment)),
    dropped,
  };
}

/** The removed words of each caption segment. The service may say more of a
 * segment after it has said that it was left out, and may use its name again
 * for what is said next. */
export function droppedWords() {
  const dropped = new Map<string, string>();
  return {
    add(
      segments: readonly string[],
      captions: readonly Heard[],
      text: string,
    ): void {
      for (const segment of segments) {
        const words = captions.find((item) => item.segment === segment)?.text;
        dropped.set(segment, text || words || "");
      }
    },
    /** Whether these words belong to what was removed. */
    has(heard: Heard): boolean {
      const words = dropped.get(heard.segment);
      if (words === undefined) return false;
      if (partOf(words, heard.text)) return true;
      dropped.delete(heard.segment);
      return false;
    },
    clear: () => dropped.clear(),
  };
}
