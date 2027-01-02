/** What the agent reports during a call (topic `meeting.events`), and what the
 * page knows after each report. It arrives from outside, so it is checked; a
 * type or a field that this build does not know is left out. */
import { z } from "zod";
import type { BoardPointer } from "../../../features/agent-calls/contracts";

const seconds = z.number().int().nonnegative();
const rev = z.number().int().positive();
const eventId = z.string().regex(/^[0-9a-f]{64}$/);
const word = z.string().max(40);
// As long as the service makes them: a longer name would lose the whole event.
const place = z.string().max(40);

const REPORT = z.discriminatedUnion("type", [
  z.object({ type: z.literal("card"), message: eventId }),
  z.object({
    type: z.literal("activity"),
    text: z.string().max(300).nullish(),
    // A kind that this build has no words for is shown with its text.
    kind: word.optional(),
  }),
  z.object({
    type: z.literal("board"),
    rev,
    message: eventId,
    shown: z.boolean(),
  }),
  z.object({
    type: z.literal("pointer"),
    rev,
    target: place.nullable(),
    seen: z.array(place).max(500).nullable(),
  }),
  z.object({
    type: z.literal("trouble"),
    part: word,
    over: z.boolean(),
    until: seconds.nullish(),
  }),
  z.object({ type: z.literal("ending"), in: seconds.nullable(), why: word }),
  z.object({ type: z.literal("out"), why: word }),
  // Words that were heard and not taken as meant for the agent.
  z.object({
    type: z.literal("left_out"),
    id: z.string().max(40),
    text: z.string().max(2000),
  }),
]);
export type Report = z.output<typeof REPORT>;

export function readReport(text: string): Report | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const report = REPORT.safeParse(data);
  return report.success ? report.data : undefined;
}

export type Reports = Readonly<{
  /** The message that stands for the call. */
  card?: string | undefined;
  /** What the agent does while it says nothing, and of which kind. */
  activity?: string | undefined;
  kind?: string | undefined;
  /** The newest board that has been announced. */
  board?: Readonly<{ rev: number; message: string }> | undefined;
  pointer?: BoardPointer | undefined;
  /** The parts that don't work, with when they are expected to again. */
  troubles: Readonly<Record<string, number | null>>;
  /** The call is about to end, in so many seconds. */
  ending?: Readonly<{ seconds: number; why: string }> | undefined;
}>;

export const NO_REPORTS: Reports = { troubles: {} };

function troubled(
  troubles: Reports["troubles"],
  report: Extract<Report, { type: "trouble" }>,
): Reports["troubles"] {
  const { [report.part]: _known, ...others } = troubles;
  if (report.over) return others;
  return { ...others, [report.part]: report.until ?? null };
}

/** `out` changes nothing here: the call leaves at once. Neither does
 * `left_out`, which is about what the person said and not about the agent. */
export function applyReport(reports: Reports, report: Report): Reports {
  switch (report.type) {
    case "card":
      return { ...reports, card: report.message };
    case "activity":
      return {
        ...reports,
        activity: report.text ?? undefined,
        kind: report.text ? report.kind : undefined,
      };
    case "board":
      // The higher `rev` counts, whatever order the reports arrive in.
      if (reports.board && reports.board.rev > report.rev) return reports;
      return {
        ...reports,
        board: { rev: report.rev, message: report.message },
      };
    case "pointer":
      return {
        ...reports,
        pointer: { rev: report.rev, target: report.target, seen: report.seen },
      };
    case "trouble":
      return { ...reports, troubles: troubled(reports.troubles, report) };
    case "ending":
      return {
        ...reports,
        ending:
          report.in === null
            ? undefined
            : { seconds: report.in, why: report.why },
      };
    case "out":
    case "left_out":
      return reports;
  }
}
