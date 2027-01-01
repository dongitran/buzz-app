/** What is lit and what is pale on a drawing that is on the screen. The marks are
 * attributes that the style sheet draws, so a redraw only has to set them again. */
import type { BoardPointer } from "../../../features/agent-calls/contracts";

const BOXES = ".pele-node, .pele-cluster";

/** Lights the target, makes pale what has not been mentioned and returns what is
 * lit. A place that the drawing does not have changes nothing. */
export function highlight(
  root: Element,
  pointer: BoardPointer | undefined,
  places: readonly string[],
): Element | undefined {
  const table = root.querySelector("table");
  return table
    ? lightTable(table, pointer?.target ?? null, places)
    : lightDiagram(root, pointer, places);
}

/** A table never gets pale: only a row or a cell is lit. */
function lightTable(
  table: Element,
  target: string | null,
  places: readonly string[],
): Element | undefined {
  const lit = table.querySelector("[data-lit]");
  if (target !== null && !places.includes(target)) return lit ?? undefined;
  lit?.removeAttribute("data-lit");
  if (target === null) return undefined;
  // The two forms of a place name: the row `3` and the cell `B3`.
  const name = /^\d+$/.test(target) ? "data-row" : "data-cell";
  const found = Array.from(table.querySelectorAll(`[${name}]`)).find(
    (element) => element.getAttribute(name) === target,
  );
  found?.setAttribute("data-lit", "");
  return found;
}

/** What a pointer names of what the drawing has. */
function namedPlaces(
  pointer: BoardPointer | undefined,
  known: ReadonlySet<string>,
) {
  const target =
    pointer?.target && known.has(pointer.target) ? pointer.target : undefined;
  const mentioned = [...(pointer?.seen ?? []), ...(target ? [target] : [])];
  const seen = pointer?.seen
    ? new Set(mentioned.filter((place) => known.has(place)))
    : undefined;
  const names = !!pointer?.target || !!pointer?.seen?.length;
  /** It names places, and the drawing has none of them. */
  const elsewhere = names && !target && !seen?.size;
  return { target, seen, elsewhere };
}

function lightDiagram(
  root: Element,
  pointer: BoardPointer | undefined,
  places: readonly string[],
): Element | undefined {
  const known = new Set(places);
  const { target, seen, elsewhere } = namedPlaces(pointer, known);
  if (elsewhere) return root.querySelector("[data-lit]") ?? undefined;
  const items = Array.from(root.querySelectorAll("[data-id]"));
  const pale = seen ? paleItems(items, seen, known) : new Set<Element>();
  let lit: Element | undefined;
  for (const item of items) {
    const isTarget = item.matches(BOXES) && nameOf(item) === target;
    item.toggleAttribute("data-pale", pale.has(item));
    item.toggleAttribute("data-lit", isTarget);
    if (isTarget) lit ??= item;
  }
  return lit;
}

const nameOf = (item: Element): string => item.getAttribute("data-id") ?? "";

/** Everything that is not normal: what `seen` does not name, groups with nothing
 * seen in them, and lines that do not join two normal boxes. */
function paleItems(
  items: readonly Element[],
  seen: ReadonlySet<string>,
  known: ReadonlySet<string>,
): Set<Element> {
  const normal = withGroups(items, seen);
  const all = [...known].every((name) => normal.has(name));
  const lines = new Map(
    items
      .filter((item) => item.matches(".pele-edge"))
      .map((line) => {
        const ends = lineEnds(line, items, known);
        return [nameOf(line), ends ? ends.every((e) => normal.has(e)) : all];
      }),
  );
  return new Set(
    items.filter((item) => {
      if (item.matches(`${BOXES}, .pele-lifeline`))
        return !normal.has(nameOf(item));
      if (item.matches(".pele-edge, .pele-edge-label"))
        return !(lines.get(nameOf(item)) ?? all);
      return !all;
    }),
  );
}

/** The seen names, and the groups that have something seen inside. The drawing
 * does not nest boxes in their groups, so this goes by where they are. */
function withGroups(
  items: readonly Element[],
  seen: ReadonlySet<string>,
): Set<string> {
  const normal = new Set(seen);
  const inside = items
    .filter((item) => item.matches(BOXES) && seen.has(nameOf(item)))
    .map((item) => item.getBoundingClientRect());
  for (const group of items.filter((item) => item.matches(".pele-cluster"))) {
    const frame = group.getBoundingClientRect();
    if (inside.some((box) => holds(frame, box))) normal.add(nameOf(group));
  }
  return normal;
}

/** Whether the centre of the smaller `box` lies within `frame`. */
function holds(frame: DOMRect, box: DOMRect): boolean {
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return (
    frame.width * frame.height > box.width * box.height &&
    x >= frame.left &&
    x <= frame.right &&
    y >= frame.top &&
    y <= frame.bottom
  );
}

/** The two boxes that a line joins, where that can be told. */
function lineEnds(
  line: Element,
  items: readonly Element[],
  known: ReadonlySet<string>,
): readonly string[] | undefined {
  if (line.matches(".pele-message")) return messageEnds(line, items);
  // `L_from_to_0` in a flow chart, `id_from_to_0` in class and entity diagrams.
  // Names may hold `_` themselves, so try every split.
  const body = /^(?:L|id)_(.+)_\d+$/.exec(nameOf(line))?.[1] ?? "";
  for (let at = body.indexOf("_"); at > 0; at = body.indexOf("_", at + 1)) {
    const ends = [body.slice(0, at), body.slice(at + 1)].map(
      (end) => /^entity-(.+)-\d+$/.exec(end)?.[1] ?? end,
    );
    if (ends.every((end) => known.has(end))) return ends;
  }
  return undefined;
}

/** A message of a sequence diagram runs from one lifeline to another. */
function messageEnds(
  line: Element,
  items: readonly Element[],
): readonly string[] | undefined {
  const lifelines = items
    .filter((item) => item.matches(".pele-lifeline"))
    .map((item) => {
      const box = item.getBoundingClientRect();
      return { name: nameOf(item), x: box.left + box.width / 2 };
    });
  const { left, right } = line.getBoundingClientRect();
  const nearest = (x: number) =>
    lifelines.reduce<(typeof lifelines)[number] | undefined>(
      (best, next) =>
        !best || Math.abs(next.x - x) < Math.abs(best.x - x) ? next : best,
      undefined,
    )?.name;
  const ends = [nearest(left), nearest(right)];
  return ends.every((end): end is string => end !== undefined)
    ? ends
    : undefined;
}
