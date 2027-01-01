/** What can be pointed at on a drawing, named as the agent names it: boxes and
 * groups of a diagram, rows and cells of a table, labels of a chart. */

const MOST_PLACES = 200;

/** Names of the boxes and groups of a drawn diagram. Lines are no places. */
export function placesInDiagram(root: Element): readonly string[] {
  const names = Array.from(
    root.querySelectorAll(".pele-node[data-id], .pele-cluster[data-id]"),
    (element) => element.getAttribute("data-id") ?? "",
  );
  return [...new Set(names)].filter(Boolean).slice(0, MOST_PLACES);
}

/** The places of a parsed OpenUI card. */
export const placesInCard = (root: unknown): readonly string[] =>
  placesIn(root).slice(0, MOST_PLACES);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const propsOf = (node: unknown): Record<string, unknown> =>
  isRecord(node) && isRecord(node.props) ? node.props : {};

/** The data of each column of a table, as parsed. */
export const columnData = (columns: readonly unknown[]): unknown[][] =>
  columns.map((column) => {
    const { data } = propsOf(column);
    return Array.isArray(data) ? data : [];
  });

/** `1` to the last row, then `A1`, `A2` and so on by column. */
function tablePlaces(columns: readonly unknown[]): string[] {
  const length = Math.max(0, ...columnData(columns).map((data) => data.length));
  const rows = Array.from({ length }, (_, row) => String(row + 1));
  const cells = columns.flatMap((_, at) =>
    rows.map((row) => `${String.fromCharCode(65 + at)}${row}`),
  );
  return [...rows, ...cells];
}

function placesIn(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(placesIn);
  if (!isRecord(node)) return [];
  const props = propsOf(node);
  if (node.typeName === "Table" && Array.isArray(props.columns))
    return tablePlaces(props.columns);
  if (Array.isArray(props.labels))
    return props.labels.map((_, at) => String(at + 1));
  return Object.values(node).flatMap(placesIn);
}
