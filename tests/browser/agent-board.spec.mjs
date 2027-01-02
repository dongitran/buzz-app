// The board of a call as the window of a call feeds it: a drawing that changes,
// and boxes that light up one after the other.
import { expect, test } from "./playwright-test.mjs";
import { previewFixtures } from "./vite-server.mjs";

let fixtures;
test.beforeAll(async () => {
  fixtures = await previewFixtures(["tests/fixtures/agent-board.html"]);
});
test.afterAll(async () => {
  await fixtures?.close();
});

const open = (page) =>
  page.goto(`${fixtures.origin}/tests/fixtures/agent-board.html`);
const draw = (page, board) =>
  page.evaluate((payload) => window.board.draw("d".repeat(64), payload), board);
const point = (page, pointer) =>
  page.evaluate((next) => window.board.point(next), pointer);
const reported = (page) => page.evaluate(() => window.board.shown);

/** How each named part of a drawing looks: its opacity and its outline. */
const looks = (picture) =>
  picture.evaluate((element) =>
    Object.fromEntries(
      Array.from(element.querySelectorAll("[data-id]"), (part) => {
        const shape = part.querySelector("rect, polygon, path") ?? part;
        const { opacity } = getComputedStyle(part);
        const { strokeWidth } = getComputedStyle(shape);
        return [part.getAttribute("data-id"), `${opacity} ${strokeWidth}`];
      }),
    ),
  );

const drawing = {
  rev: 1,
  kind: "mermaid",
  title: "How to sign in",
  content: "flowchart LR\n  A[Open the page] --> B[Sign in]",
  shown: true,
};
/** All of a label. Not 1: WebKit measures a hair less than all of a text in an
 * SVG that is wholly in view. */
const WHOLE = { ratio: 0.9 };
/** A chart of `count` boxes below each other. */
const steps = (count) =>
  [
    "flowchart TD",
    ...Array.from(
      { length: count - 1 },
      (_, n) => `  S${n + 1}[Step ${n + 1}] --> S${n + 2}[Step ${n + 2}]`,
    ),
  ].join("\n");
const changed = {
  ...drawing,
  rev: 2,
  content: `${drawing.content}\n  B --> C[Welcome]`,
};

test.describe("The board of a call", () => {
  test("User can follow on a diagram what the agent is talking about", async ({
    page,
  }) => {
    await open(page);
    await draw(page, drawing);
    const picture = page.getByRole("img", { name: "How to sign in" });
    await expect(picture).toContainText("Sign in");
    await draw(page, changed);
    await expect(picture).toContainText("Welcome");
    await expect
      .poll(() => reported(page))
      .toEqual([
        { rev: 1, ok: true, places: ["A", "B"] },
        { rev: 2, ok: true, places: ["A", "B", "C"] },
      ]);

    await point(page, { rev: 2, target: "B", seen: ["A", "B"] });
    await expect
      .poll(() => looks(picture))
      .toMatchObject({
        A: "1 1px",
        B: "1 3px",
        C: "0.35 1px",
        L_A_B_0: "1 1px",
        L_B_C_0: "0.35 1px",
      });

    await point(page, { rev: 2, target: null, seen: null });
    await expect
      .poll(() => looks(picture))
      .toMatchObject({ A: "1 1px", B: "1 1px", C: "1 1px", L_B_C_0: "1 1px" });
  });

  test("User can see the whole of a diagram, however small the window", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 520 });
    await open(page);
    await draw(page, { ...drawing, content: steps(5) });
    const picture = page.getByRole("img", { name: "How to sign in" });
    // Without being fitted, the last boxes would be below the edge.
    await expect(picture.getByText("Step 5")).toBeInViewport(WHOLE);
    await expect(picture.getByText("Step 1")).toBeInViewport(WHOLE);
    // The diagram makes itself anew at another width.
    await page.setViewportSize({ width: 360, height: 500 });
    await expect(picture.getByText("Step 5")).toBeInViewport(WHOLE);
  });

  test("User can follow the agent on a diagram too large to fit", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 520 });
    await open(page);
    await draw(page, { ...drawing, content: steps(14) });
    const last = page
      .getByRole("img", { name: "How to sign in" })
      .getByText("Step 14");
    // It keeps a size that can be read, and scrolls instead.
    await expect(last).toBeAttached();
    await expect(last).not.toBeInViewport();
    await point(page, { rev: 1, target: "S14", seen: ["S14"] });
    await expect(last).toBeInViewport(WHOLE);
  });

  test("User can see the row and the value that the agent is talking about", async ({
    page,
  }) => {
    await open(page);
    await draw(page, {
      rev: 1,
      kind: "openui",
      title: "Three plans",
      content: [
        "root = Stack([card])",
        "card = Card([table])",
        "table = Table([c0, c1])",
        'c0 = Col("Plan", ["Basic", "Plus"], "string")',
        'c1 = Col("Per month", [10, 25], "number")',
      ].join("\n"),
      shown: true,
    });
    const table = page.getByRole("table", { name: "Three plans" });
    await point(page, { rev: 1, target: "2", seen: ["2"] });
    const background = (name) =>
      table
        .getByRole("cell", { name })
        .evaluate((cell) => getComputedStyle(cell).backgroundColor);
    await expect
      .poll(async () => (await background("Plus")) !== (await background("10")))
      .toBe(true);

    await draw(page, {
      rev: 2,
      kind: "openui",
      title: "Sales",
      content: [
        "root = Stack([chart])",
        'chart = BarChart(["Jan", "Feb"], [a])',
        'a = Series("Sales", [3, 4])',
      ].join("\n"),
      shown: true,
    });
    await expect(page.getByRole("img", { name: "Sales" })).toBeVisible();
    await point(page, { rev: 2, target: "2", seen: ["2"] });
    await expect(page.getByText("Feb: Sales 4")).toBeVisible();
  });
});
