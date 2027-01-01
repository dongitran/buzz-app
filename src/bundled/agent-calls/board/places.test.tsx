// The places of drawings, named as the agent names them.
import { renderAsync } from "pele/lazy";
import { expect, it } from "vitest";
import { checkSource } from "../../openui/OpenUIBlock";
import { chartValues, plainTable } from "./card-content";
import { placesInCard, placesInDiagram } from "./places";
import { FLOWCHART, TABLE } from "./testing";

const card = (source: string) => {
  const { root, problems } = checkSource(source);
  expect(problems).toEqual([]);
  return root;
};

const CHART = [
  "root = Stack([chart])",
  'chart = BarChart(["Jan", "Feb"], [a, b])',
  'a = Series("Sales", [3, 4])',
  'b = Series("Cost", [1, 2])',
].join("\n");

const PIE = 'root = Stack([chart])\nchart = PieChart(["Cats", "Dogs"], [3, 4])';

it("names the boxes and groups of a diagram, and no lines", async () => {
  const { svg } = await renderAsync(
    `${FLOWCHART}\n  subgraph g1\n    E\n  end`,
  );
  const root = document.createElement("div");
  root.innerHTML = svg;
  expect(placesInDiagram(root)).toEqual(["g1", "A", "B", "C", "D", "E"]);
});

it("names at most 200 places", async () => {
  const boxes = Array.from({ length: 250 }, (_, n) => `  n${n}`).join("\n");
  const { svg } = await renderAsync(`flowchart TB\n${boxes}`);
  const root = document.createElement("div");
  root.innerHTML = svg;
  expect(placesInDiagram(root)).toHaveLength(200);
});

it("names the rows and cells of a table, and the labels of a chart", () => {
  expect(placesInCard(card(TABLE))).toEqual(["1", "2", "A1", "A2", "B1", "B2"]);
  expect(placesInCard(card(CHART))).toEqual(["1", "2"]);
  expect(placesInCard(card(PIE))).toEqual(["1", "2"]);
});

it("says the values of a chart under a label", () => {
  expect(chartValues(card(CHART), "2")).toBe("Feb: Sales 4 · Cost 2");
  expect(chartValues(card(PIE), "1")).toBe("Cats: 3");
  expect(chartValues(card(PIE), "3")).toBeUndefined();
  expect(chartValues(card(PIE), "A1")).toBeUndefined();
  expect(chartValues(card(TABLE), "1")).toBeUndefined();
});

it("draws a plain table itself, and leaves other cards to OpenUI", () => {
  expect(plainTable(card(TABLE))).toEqual({
    heading: "Three plans",
    notes: [],
    columns: [
      { label: "Plan", numeric: false, cells: ["Basic", "Plus"] },
      { label: "Per month", numeric: true, cells: ["100000", "250000"] },
    ],
  });
  expect(plainTable(card(CHART))).toBeUndefined();
});

it("says what is wrong with a source", () => {
  expect(checkSource("root = Stack([missing])").problems.join()).toMatch(
    /missing/,
  );
  expect(checkSource("").problems).not.toEqual([]);
});
