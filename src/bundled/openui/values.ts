import { createContext } from "react";

/** A component call the parser resolved, as a prop value. */
export type ElementValue = Readonly<{
  type: "element";
  typeName: string;
  props: Record<string, unknown>;
}>;

export function isElement(value: unknown): value is ElementValue {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "element" &&
    "typeName" in value &&
    "props" in value &&
    typeof value.props === "object" &&
    value.props !== null
  );
}

/** A prop that should be a list, however the block wrote it. */
export function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === null || value === undefined ? [] : [value];
}

export const elements = (value: unknown) => list(value).filter(isElement);

export function text(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : "";
}

export function number(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(text(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Only web addresses open: a block can be written by anyone who can post. */
export function webAddress(value: unknown): URL | undefined {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" || url.protocol === "http:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/** Whether this block can answer its message. */
export const CanReply = createContext(false);
/** Field names to the labels people read, inside one form. */
export const FieldLabels = createContext<ReadonlyMap<string, string>>(
  new Map(),
);
/** Whether a labelled field already names the input inside it. */
export const InField = createContext(false);

/** What a submitted form says, by label, leaving out what was left empty. */
export function formAnswers(
  stored: unknown,
  labels: ReadonlyMap<string, string>,
): Record<string, string> {
  const answers: Record<string, string> = {};
  if (typeof stored !== "object" || stored === null) return answers;
  for (const [name, entry] of Object.entries(stored)) {
    const value: unknown =
      typeof entry === "object" && entry !== null && "value" in entry
        ? entry.value
        : entry;
    const answer =
      typeof value === "object" && value !== null
        ? Object.entries(value)
            .filter(([, checked]) => checked === true)
            .map(([option]) => option)
            .join(", ")
        : text(value).trim();
    if (answer) answers[labels.get(name) ?? name] = answer;
  }
  return answers;
}

/** The message a button sends: its text, then one line per filled field. */
export function answerText(
  message: string,
  answers: Readonly<Record<string, unknown>> | undefined,
): string {
  const lines = Object.entries(answers ?? {}).map(
    ([label, value]) => `${label}: ${text(value)}`,
  );
  return [message, ...lines].join("\n");
}
