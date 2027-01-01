/** What a parsed OpenUI card holds that the board draws or names itself. */
import { columnData, isRecord, propsOf } from "./places";

export type PlainTable = Readonly<{
  /** Heading and lines of text around the table. */
  heading?: string | undefined;
  notes: readonly string[];
  columns: readonly Readonly<{
    label: string;
    numeric: boolean;
    cells: readonly string[];
  }>[];
}>;

type Element = Readonly<{ typeName: string; props: Record<string, unknown> }>;

/** Every component of a card, outermost first. */
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isRecord(node)) return [];
  const own =
    typeof node.typeName === "string"
      ? [{ typeName: node.typeName, props: propsOf(node) }]
      : [];
  return [...own, ...Object.values(node).flatMap(elements)];
}

const text = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const isCell = (value: unknown): boolean =>
  value === null || ["string", "number", "boolean"].includes(typeof value);

const AROUND = new Set([
  "Stack",
  "Card",
  "CardHeader",
  "TextContent",
  "Table",
  "Col",
]);

/** The card as one table with text around it, or undefined when it is more than
 * that. The board draws such a table itself: every row, so that any can be lit. */
export function plainTable(root: unknown): PlainTable | undefined {
  const all = elements(root);
  const tables = all.filter((element) => element.typeName === "Table");
  const columns = tables[0]?.props.columns;
  if (tables.length !== 1 || !Array.isArray(columns)) return undefined;
  if (!all.every((element) => AROUND.has(element.typeName))) return undefined;
  const data = columnData(columns);
  if (!data.flat().every(isCell)) return undefined;
  const header = all.find((element) => element.typeName === "CardHeader");
  return {
    heading: text(header?.props.title) || undefined,
    notes: [
      text(header?.props.subtitle),
      ...all
        .filter((element) => element.typeName === "TextContent")
        .map((element) => text(element.props.text)),
    ].filter(Boolean),
    columns: columns.map((column, at) => ({
      label: text(propsOf(column).label),
      numeric: propsOf(column).type === "number",
      cells: (data[at] ?? []).map((cell) => String(cell ?? "")),
    })),
  };
}

/** What a chart says under a label, such as "March: Sales 3 · Cost 1". A chart
 * draws itself on a canvas, where nothing can be lit. */
export function chartValues(root: unknown, place: string): string | undefined {
  const chart = elements(root).find((e) => Array.isArray(e.props.labels));
  if (!chart) return undefined;
  const { labels, series, values } = chart.props;
  const at = Number(place) - 1;
  if (!Array.isArray(labels) || !/^\d+$/.test(place) || at >= labels.length)
    return undefined;
  const found = Array.isArray(series)
    ? series.map((item) => {
        const { category, values } = propsOf(item);
        const value = Array.isArray(values) ? text(values[at]) : "";
        return `${text(category)} ${value}`.trim();
      })
    : [Array.isArray(values) ? text(values[at]) : ""];
  const name = text(labels[at]);
  const shown = found.filter(Boolean).join(" · ");
  return shown ? `${name}: ${shown}` : name;
}
