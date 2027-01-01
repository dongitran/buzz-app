// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type {
  BoardPointer,
  BoardProps,
  BoardShown,
} from "../../../features/agent-calls/contracts";
import Board from "./Board";
import { AGENT, CALL, CHANNEL, FLOWCHART, fakeThread, TABLE } from "./testing";

// The libraries that draw are large: load them once, outside the tests' time.
beforeAll(async () => {
  await Promise.all([import("./Diagram"), import("./OpenUIDrawing")]);
}, 60_000);
beforeEach(() => {
  // jsdom lays nothing out, and a drawing waits for a width.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const CARD = "c".repeat(64);
const id = (n: number) => n.toString(16).repeat(64);
const drawing = (rev: number, changes: object = {}) => ({
  rev,
  kind: "screen",
  title: `Page ${rev}`,
  content: "https://example.org/",
  shown: true,
  ...changes,
});
const table = (rev: number) =>
  drawing(rev, { kind: "openui", title: "Three plans", content: TABLE });

function show({
  announced,
  strict = false,
}: {
  announced?: BoardProps["announced"];
  strict?: boolean;
} = {}) {
  const thread = fakeThread();
  const onShown = vi.fn<(result: BoardShown) => void>();
  const board = (pointer?: BoardPointer) => {
    const element = (
      <Board
        session={thread.session}
        channelId={CHANNEL}
        call={CALL}
        agent={{ pubkey: AGENT, name: "Bee" }}
        card={CARD}
        announced={announced}
        pointer={pointer}
        onShown={onShown}
      />
    );
    return strict ? <StrictMode>{element}</StrictMode> : element;
  };
  const view = render(board());
  return {
    ...view,
    onShown,
    thread,
    draw: (key: number, payload: object) =>
      act(() => thread.draw(id(key), payload)),
    point: (pointer: BoardPointer) => view.rerender(board(pointer)),
  };
}

const heading = () => screen.getByRole("heading", { level: 3 }).textContent;
const button = (name: string) => screen.getByRole("button", { name });
const lit = () => document.querySelector("[data-lit]")?.textContent;

it("says that there is nothing, and shows a drawing once it is written", async () => {
  const board = show();
  expect(screen.getByText("Nothing on the board yet")).toBeInTheDocument();
  board.draw(1, drawing(1));
  expect(heading()).toBe("Page 1");
  expect(screen.getByText("What other apps show")).toBeInTheDocument();
});

it("reports each drawing once, also when React draws twice", async () => {
  const board = show({ strict: true });
  board.draw(1, drawing(1, { kind: "mermaid", content: FLOWCHART }));
  await vi.waitFor(() => expect(board.onShown).toHaveBeenCalled());
  expect(board.onShown.mock.calls).toEqual([
    [{ rev: 1, ok: true, places: ["A", "B", "C", "D"] }],
  ]);
  // The same revision written again is no news.
  board.draw(
    1,
    drawing(1, { kind: "mermaid", content: `${FLOWCHART}\n  D --> E` }),
  );
  await vi.waitFor(() =>
    expect(screen.getByRole("img")).toHaveTextContent("E"),
  );
  expect(board.onShown).toHaveBeenCalledTimes(1);
  board.draw(1, table(2));
  await vi.waitFor(() => expect(board.onShown).toHaveBeenCalledTimes(2));
  expect(board.onShown).toHaveBeenLastCalledWith({
    rev: 2,
    ok: true,
    places: ["1", "2", "A1", "A2", "B1", "B2"],
  });
});

it("reports what is wrong with a drawing that cannot be drawn", async () => {
  const board = show();
  board.draw(1, drawing(1, { kind: "mermaid", content: "flowchart LR\n  A[" }));
  await vi.waitFor(() => expect(board.onShown).toHaveBeenCalled());
  const result = board.onShown.mock.calls[0]?.[0];
  expect(result).toMatchObject({ rev: 1, ok: false });
  expect(result?.error?.length).toBeGreaterThan(0);
  expect(result?.error?.length).toBeLessThanOrEqual(300);
});

it("reports a cleared board, and shows it as empty", () => {
  const board = show();
  board.draw(1, drawing(1));
  board.draw(1, drawing(2, { shown: false }));
  expect(screen.getByText("Nothing on the board yet")).toBeInTheDocument();
  expect(board.onShown).toHaveBeenLastCalledWith({
    rev: 2,
    ok: true,
    places: [],
  });
});

it("keeps the drawing before while one of another kind is made", async () => {
  const board = show();
  board.draw(1, table(1));
  await screen.findByRole("table", { name: "Three plans" });
  board.draw(1, drawing(2, { kind: "mermaid", content: FLOWCHART }));
  expect(screen.getByRole("table")).toBeInTheDocument();
  await vi.waitFor(() => expect(screen.queryByRole("table")).toBeNull());
  expect(screen.getByRole("img")).toHaveTextContent("Sign up");
  expect(board.onShown).toHaveBeenCalledTimes(2);
});

it("keeps somebody on an older board until they ask to go back", () => {
  const board = show();
  board.draw(1, drawing(1));
  board.draw(2, drawing(2));
  expect(heading()).toBe("Page 2");
  expect(screen.queryByRole("button", { name: "Back to Bee" })).toBeNull();
  fireEvent.click(button("Previous board"));
  expect(heading()).toBe("Page 1");
  board.draw(3, drawing(3));
  expect(heading()).toBe("Page 1");
  fireEvent.click(button("Next board"));
  expect(heading()).toBe("Page 2");
  fireEvent.click(button("Back to Bee"));
  expect(heading()).toBe("Page 3");
  expect(screen.queryByRole("button", { name: "Back to Bee" })).toBeNull();
});

it("keeps the large view open while the drawing changes", async () => {
  const board = show();
  board.draw(1, drawing(1));
  fireEvent.click(button("Expand drawing"));
  const large = await screen.findByRole("dialog", { name: "Page 1" });
  board.draw(2, drawing(2));
  expect(large).toBeInTheDocument();
  expect(large).toHaveAccessibleName("Page 2");
  board.draw(3, drawing(3, { shown: false }));
  expect(
    within(large).getByText("Nothing on the board yet"),
  ).toBeInTheDocument();
  fireEvent.click(within(large).getByRole("button", { name: "Close drawing" }));
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("drops a pointer for an older drawing, and keeps one for a newer", async () => {
  const board = show();
  board.draw(1, table(1));
  await screen.findByRole("table", { name: "Three plans" });
  board.point({ rev: 1, target: "B1", seen: ["B1"] });
  expect(lit()).toBe("100000");
  // One that is ahead waits for its drawing, and the one before stays.
  board.point({ rev: 2, target: "B2", seen: ["B1", "B2"] });
  expect(lit()).toBe("100000");
  board.draw(1, table(2));
  await vi.waitFor(() => expect(lit()).toBe("250000"));
  // One for a drawing that is gone changes nothing.
  board.point({ rev: 1, target: "A1", seen: ["A1"] });
  expect(lit()).not.toBe("Basic");
});

it("reads the thread again when an announced drawing does not arrive", () => {
  vi.useFakeTimers();
  const board = show({ announced: { rev: 2, message: id(9) } });
  board.draw(1, drawing(1));
  expect(board.thread.counts.refreshed).toBe(1);
  act(() => vi.advanceTimersByTime(300));
  expect(board.thread.counts.refreshed).toBe(2);
  // Meanwhile the drawing before stays.
  expect(heading()).toBe("Page 1");
});

it("offers to read again when the thread cannot be read", () => {
  const board = show();
  act(() => board.thread.fail());
  expect(screen.getByRole("alert")).toHaveTextContent(
    "The board couldn’t be read.",
  );
  fireEvent.click(button("Try again"));
  expect(board.thread.counts.refreshed).toBe(2);
});

it("links the source of a drawing only when it is a web address", () => {
  const board = show();
  board.draw(1, drawing(1, { source: "The price page of example.org" }));
  expect(screen.getByText("The price page of example.org")).toBeInTheDocument();
  expect(screen.queryByRole("link")).toBeNull();
  board.draw(
    1,
    drawing(2, {
      source: "javascript:alert(1) and https://example.org/p?q=1.",
    }),
  );
  expect(screen.getByRole("link")).toHaveAttribute(
    "href",
    "https://example.org/p?q=1",
  );
});

it("closes its view of the thread when it goes", () => {
  const board = show();
  expect(board.thread.counts.opened).toBe(1);
  board.unmount();
  expect(board.thread.counts.disposed).toBe(1);
});
