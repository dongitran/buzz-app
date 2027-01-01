/** What became of drawing one revision of a board. */
export type Drawn = Readonly<{
  rev: number;
  places: readonly string[];
  /** Why it could not be drawn, in the words of the drawing library. */
  error?: string | undefined;
}>;

/** The longest error that a page may report. */
const MOST_ERROR = 300;

/** Cuts without leaving half of a character that takes two code units. */
export function shortError(message: string): string {
  const cut = message.slice(0, MOST_ERROR);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
