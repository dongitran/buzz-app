// What is lit and what is pale, on drawings made by the libraries that draw them.
import { renderAsync } from "pele/lazy";
import { afterEach, expect, it } from "vitest";
import type { BoardPointer } from "../../../features/agent-calls/contracts";
import { highlight } from "./highlight";
import { placesInDiagram } from "./places";

afterEach(() => {
  document.body.replaceChildren();
});

async function diagram(code: string) {
  const { svg } = await renderAsync(code);
  const root = document.createElement("div");
  root.innerHTML = svg;
  document.body.append(root);
  return { root, places: placesInDiagram(root) };
}

const pointer = (
  target: string | null,
  seen: readonly string[] | null,
): BoardPointer => ({ rev: 1, target, seen });

const names = (root: Element, marked: string) =>
  Array.from(root.querySelectorAll(marked), (e) => e.getAttribute("data-id"));

const CHART = "flowchart LR\n  A[One] --> B[Two]\n  B --> C[Three]";

it("lights the target, leaves what was seen and makes the rest pale", async () => {
  const { root, places } = await diagram(CHART);
  const lit = highlight(root, pointer("B", ["A", "B"]), places);
  expect(lit?.getAttribute("data-id")).toBe("B");
  expect(names(root, "[data-lit]")).toEqual(["B"]);
  expect(names(root, ".pele-node[data-pale]")).toEqual(["C"]);
  // A line is normal when both its ends are.
  expect(names(root, ".pele-edge[data-pale]")).toEqual(["L_B_C_0"]);

  highlight(root, pointer(null, null), places);
  expect(root.querySelector("[data-lit], [data-pale]")).toBeNull();
});

it("changes nothing for a place that the drawing does not have", async () => {
  const { root, places } = await diagram(CHART);
  highlight(root, pointer("A", ["A"]), places);
  const before = root.innerHTML;
  highlight(root, pointer("Z", ["Z"]), places);
  expect(root.innerHTML).toBe(before);
  // The places that it does have still count.
  highlight(root, pointer("Z", ["C", "Z"]), places);
  expect(names(root, ".pele-node[data-pale]")).toEqual(["A", "B"]);
  expect(names(root, "[data-lit]")).toEqual([]);
});

it("shows everything when there is no pointer", async () => {
  const { root, places } = await diagram(CHART);
  highlight(root, pointer("A", ["A"]), places);
  expect(highlight(root, undefined, places)).toBeUndefined();
  expect(root.querySelector("[data-lit], [data-pale]")).toBeNull();
});

/** jsdom lays nothing out: put each box where the test says it is. */
function place(root: Element, id: string, x: number, y: number, size: number) {
  for (const element of root.querySelectorAll(`[data-id="${id}"]`))
    element.getBoundingClientRect = () => new DOMRect(x, y, size, size);
}

it("keeps a group normal as soon as something in it is", async () => {
  const { root, places } = await diagram(
    "flowchart LR\n  subgraph g1[Front]\n    A\n  end\n  subgraph g2[Back]\n    B\n  end\n  A --> B",
  );
  expect([...places].sort()).toEqual(["A", "B", "g1", "g2"]);
  place(root, "g1", 0, 0, 100);
  place(root, "g2", 200, 0, 100);
  place(root, "A", 20, 20, 10);
  place(root, "B", 220, 20, 10);
  highlight(root, pointer("A", ["A"]), places);
  expect(
    names(root, ".pele-cluster[data-pale], .pele-node[data-pale]"),
  ).toEqual(["g2", "B"]);
});

it("knows the ends of lines whose names hold an underscore", async () => {
  const { root, places } = await diagram(
    "flowchart LR\n  user_db --> api_v_2\n  api_v_2 --> C",
  );
  highlight(root, pointer("user_db", ["user_db", "api_v_2"]), places);
  expect(names(root, ".pele-edge[data-pale]")).toEqual(["L_api_v_2_C_0"]);
});

it("makes the messages of a sequence pale until both ends are seen", async () => {
  const { root, places } = await diagram(
    "sequenceDiagram\n  Ann->>Shop: order\n  Shop->>Bank: charge",
  );
  expect(places).toEqual(["Ann", "Shop", "Bank"]);
  place(root, "Ann", 0, 0, 10);
  place(root, "Shop", 100, 0, 10);
  place(root, "Bank", 200, 0, 10);
  const [first, second] = root.querySelectorAll(".pele-message");
  if (!first || !second) throw new Error("No messages were drawn");
  first.getBoundingClientRect = () => new DOMRect(5, 30, 100, 2);
  second.getBoundingClientRect = () => new DOMRect(105, 60, 100, 2);
  highlight(root, pointer("Shop", ["Ann", "Shop"]), places);
  expect(first.hasAttribute("data-pale")).toBe(false);
  expect(second.hasAttribute("data-pale")).toBe(true);
});

function table() {
  const root = document.createElement("div");
  root.innerHTML = `<table><tbody>
    <tr data-row="1"><td data-cell="A1">x</td><td data-cell="B1">y</td></tr>
    <tr data-row="2"><td data-cell="A2">z</td><td data-cell="B2">w</td></tr>
  </tbody></table>`;
  return { root, places: ["1", "2", "A1", "A2", "B1", "B2"] };
}

const litText = (root: Element) =>
  root.querySelector("[data-lit]")?.textContent;

it("lights a row or a cell of a table, and makes nothing pale", () => {
  const { root, places } = table();
  highlight(root, pointer("2", ["2"]), places);
  expect(litText(root)?.replace(/\s/g, "")).toBe("zw");
  highlight(root, pointer("B1", ["2", "B1"]), places);
  expect(litText(root)).toBe("y");
  expect(root.querySelectorAll("[data-lit]")).toHaveLength(1);
  highlight(root, pointer("C9", ["C9"]), places);
  expect(litText(root)).toBe("y");
  highlight(root, pointer(null, null), places);
  expect(root.querySelector("[data-lit], [data-pale]")).toBeNull();
});
