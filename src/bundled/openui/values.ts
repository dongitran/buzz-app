import { ACTION_STEPS, type ActionPlan } from "@openuidev/react-lang";
import { createContext } from "react";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function text(value: unknown): string {
  if (typeof value === "string") return value;
  return typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : "";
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

const isPlan = (value: unknown): value is ActionPlan =>
  isRecord(value) && Array.isArray(value.steps);

/** The address a button only opens, when that is all it does. */
export function onlyOpens(action: unknown): string | undefined {
  if (!isPlan(action) || action.steps.length !== 1) return undefined;
  const [step] = action.steps;
  return step?.type === ACTION_STEPS.OpenUrl ? step.url : undefined;
}

/** A button with no action, or one that answers, sends a message. */
export const sendsReply = (action: unknown) =>
  !isPlan(action) ||
  action.steps.some((step) => step.type === ACTION_STEPS.ToAssistant);

/** Whether this block can answer its message. */
export const CanReply = createContext(false);

type Props = Record<string, unknown>;
type Parsed = { typeName: string; props: Props };

/** Every component in a parsed card, outermost first. */
function* components(node: unknown): Generator<Parsed> {
  if (Array.isArray(node)) {
    for (const item of node) yield* components(item);
    return;
  }
  if (!isRecord(node)) return;
  const { typeName, props } = node;
  if (typeof typeName === "string" && isRecord(props))
    yield { typeName, props };
  for (const value of Object.values(isRecord(props) ? props : node))
    yield* components(value);
}

/** What a field starts with: a chosen value, or its ticked boxes. */
function preset({ defaultValue, items }: Props): unknown {
  if (defaultValue !== undefined || !Array.isArray(items)) return defaultValue;
  const boxes = items.flatMap((item: unknown) =>
    isRecord(item) && isRecord(item.props) && "defaultChecked" in item.props
      ? [[text(item.props.name), item.props.defaultChecked === true]]
      : [],
  );
  return boxes.length ? Object.fromEntries(boxes) : undefined;
}

/** One form's labels and presets. OpenUI's inputs show a preset without
 * keeping it, so what was never touched has to be read from the card. */
export function formFields(root: unknown, formName: string) {
  const labels = new Map<string, string>();
  const presets: Props = {};
  for (const form of components(root)) {
    if (form.typeName !== "Form" || form.props.name !== formName) continue;
    for (const { typeName, props } of components(form.props)) {
      const input = isRecord(props.input) ? props.input.props : undefined;
      if (typeName === "FormControl" && isRecord(input))
        labels.set(text(input.name), text(props.label));
      const value = preset(props);
      if (value !== undefined) presets[text(props.name)] = value;
    }
  }
  return { labels, presets };
}

/** A field's value in words. */
function words(value: unknown): string {
  // The picker gives local midnight; an ISO string could name the day before.
  if (value instanceof Date)
    return [value.getFullYear(), value.getMonth() + 1, value.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
  if (Array.isArray(value))
    return value
      .map(words)
      .filter(Boolean)
      .join(value.some(isRecord) ? "; " : ", ");
  if (!isRecord(value)) return text(value).trim();
  const entries = Object.entries(value);
  // Tick boxes and switches: the ones that are on.
  if (entries.every(([, on]) => typeof on === "boolean"))
    return entries
      .filter(([, on]) => on)
      .map(([option]) => option)
      .join(", ");
  return entries.map(([name, item]) => `${name}: ${words(item)}`).join(", ");
}

/** What a submitted form says, by label and in the form's order, leaving out
 * what was left empty. */
export function formAnswers(
  stored: unknown,
  { labels, presets }: ReturnType<typeof formFields>,
): Record<string, string> {
  const fields: Props = { ...presets, ...(isRecord(stored) ? stored : {}) };
  const answers: Record<string, string> = {};
  for (const name of new Set([...labels.keys(), ...Object.keys(fields)])) {
    const entry = fields[name];
    const answer = words(
      isRecord(entry) && "value" in entry ? entry.value : entry,
    );
    if (answer) answers[labels.get(name) ?? name] = answer;
  }
  return answers;
}

/** The message a button sends: its text, then one line per filled field. */
export function answerText(
  message: string,
  answers: Readonly<Record<string, string>>,
): string {
  const lines = Object.entries(answers).map(
    ([label, value]) => `${label}: ${value}`,
  );
  return [message, ...lines].join("\n");
}
