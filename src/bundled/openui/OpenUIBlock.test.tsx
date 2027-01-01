// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OpenUIBlock from "./OpenUIBlock";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    media,
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom has neither of these, and the pickers call them.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
  // jsdom lays nothing out, and charts and tabs measure themselves.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const draw = (code: string, send?: (text: string) => Promise<void>) =>
  render(
    <OpenUIBlock
      code={code}
      language="openui-lang"
      reply={send ? { to: "Porter", send } : undefined}
    />,
  );

// The button's "@" carries the word joiner that agents' messages can have.
const booking = `root = Card([title, verdict, rooms, more], "card", "column", "m")
title = CardHeader("Room booking", "Second floor")
verdict = Callout("warning", "One room is taken", "Pick another")
rooms = Table([Col("Room", rows.id), Col("State", rows.state)])
rows = [{id: "Oak", state: "Taken until noon"}]
more = Accordion([AccordionItem("change", "Change the booking", [form])])
form = Form("booking", send, [which, why])
which = FormControl("Room you want", RadioGroup("room", [one], "Elm"))
one = RadioItem("Elm", "", "Elm")
why = FormControl("Purpose", Input("purpose", "What it is for"))
send = Buttons([Button("Book", @\u2060ToAssistant("Book a room"))])`;

it("draws a card and sends a form's answers only once they are confirmed", async () => {
  const user = userEvent.setup();
  const send = vi.fn(async () => {});
  draw(booking, send);
  expect(screen.getByText("Room booking")).toBeVisible();
  expect(screen.getByRole("cell", { name: "Taken until noon" })).toBeVisible();
  await user.type(screen.getByRole("textbox", { name: "Purpose" }), "Reading");
  await user.click(screen.getByRole("button", { name: "Book" }));
  const dialog = screen.getByRole("alertdialog", { name: "Send this reply?" });
  expect(dialog).toHaveTextContent("@Porter Book a room");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(send).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Book" }));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "Book a room\nRoom you want: Elm\nPurpose: Reading",
  );
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("keeps the dialog open and says so when the reply can't be sent", async () => {
  const user = userEvent.setup();
  draw(`root = Buttons([Button("Retry", @ToAssistant("Again"))])`, async () => {
    throw new Error("offline");
  });
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("alertdialog")).toBeVisible();
});

it("offers no reply where the message can't be answered", () => {
  draw(`root = Buttons([Button("Retry", @ToAssistant("Again"))])`);
  expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
});

it("opens only web addresses", async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  vi.stubGlobal("open", open);
  draw(`root = Buttons([a, b])
a = Button("Report", @OpenUrl("https://example.org/report"))
b = Button("Trap", @OpenUrl("javascript:alert(1)"))`);
  expect(screen.queryByText("Trap")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Report" }));
  expect(open).toHaveBeenCalledExactlyOnceWith(
    "https://example.org/report",
    "_blank",
    "noopener,noreferrer",
  );
});

it("never loads a picture a block points to", () => {
  const { container } = draw(`root = Stack([words, one, many, places])
words = MarkDownRenderer("!![chart](https://example.org/a.png) <img src=https://example.org/b.png> and \`![not one](x)\`")
one = Image("a floor plan", "https://example.org/c.png")
many = ImageGallery([{src: "https://example.org/d.png", alt: "a site photo"}])
places = VisualCardBlock([office, depot])
office = VisualCardItem(BoldText("text", "Office"), "one", "https://example.org/e.png")
depot = VisualCardItem(BoldText("text", "Depot"), "two", "https://example.org/f.png")`);
  expect(container.querySelector("img")).toBeNull();
  expect(container.innerHTML).not.toContain("url(");
  expect(screen.getByRole("link", { name: "chart" })).toBeVisible();
  // Code that only looks like a picture stays as written.
  expect(screen.getByText("![not one](x)")).toBeVisible();
  expect(screen.getByText("a floor plan")).toBeVisible();
  expect(screen.getByText("a site photo")).toBeVisible();
  expect(screen.getByText("Depot")).toBeVisible();
});

it("draws charts and formatted text", () => {
  draw(`root = Card([trend, split, note], "card", "column", "m")
trend = LineChart(["Mon", "Tue"], [Series("Visitors", [3, 5])])
split = HorizontalBarChart(["North gate"], [Series("Visits", [4])])
note = MarkDownRenderer("**Two** gates open")`);
  expect(screen.getByText("Two").tagName).toBe("STRONG");
  expect(
    screen.queryByText("Part of this card couldn’t be drawn"),
  ).not.toBeInTheDocument();
});

it("filters a table with the block's own list", async () => {
  const user = userEvent.setup();
  draw(`root = Stack([pick, table])
$level = "all"
pick = Select("level", [SelectItem("all", "Every level"), SelectItem("high", "High")], null, null, $level)
rows = [{name: "Sign in", level: "high"}, {name: "Sign out", level: "low"}]
shown = $level == "all" ? rows : @Filter(rows, "level", "==", $level)
table = Table([Col("Case", shown.name)])`);
  expect(screen.getByRole("cell", { name: "Sign out" })).toBeVisible();
  await user.click(screen.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "High" }));
  expect(screen.getByRole("cell", { name: "Sign in" })).toBeVisible();
  expect(
    screen.queryByRole("cell", { name: "Sign out" }),
  ).not.toBeInTheDocument();
});

it("says which part it couldn't draw and keeps the source", () => {
  draw(`root = Stack([kept, lost])
kept = TextContent("Still here")
lost = Hologram("secret words")`);
  expect(screen.getByText("Still here")).toBeVisible();
  expect(screen.getByText("Part of this card couldn’t be drawn")).toBeVisible();
  expect(screen.getByText(/Hologram\("secret words"\)/)).toBeInTheDocument();
});

it("says which part broke while it was drawn", () => {
  // A step of nothing makes OpenUI's slider fail, and it vanished silently.
  draw(`root = Card([volume])
volume = Form("volume", Buttons([]), [FormControl("Volume", step)])
step = Slider("level", "discrete", 0, 100, 0)`);
  expect(screen.getByText("Part of this card couldn’t be drawn")).toBeVisible();
  expect(screen.getByText(/Slider render failed/)).toBeInTheDocument();
});

it("shows text that isn't OpenUI as it was written", () => {
  draw("just some words");
  expect(screen.getByText("just some words")).toBeInTheDocument();
});

it("sends every kind of field, leaving out the empty ones", async () => {
  const user = userEvent.setup();
  const send = vi.fn(async () => {});
  draw(
    `root = Form("survey", send, [area, boxes, note])
area = FormControl("Areas", CheckBoxGroup("areas", [ui, api]))
ui = CheckBoxItem("Screens", "", "ui", true)
api = CheckBoxItem("Service", "", "api")
boxes = FormControl("Details", TextArea("details", "Say more"))
note = FormControl("Note", Input("note"))
send = Buttons([Button("Submit", @ToAssistant("Survey"))])`,
    send,
  );
  await user.click(screen.getByRole("checkbox", { name: "Service" }));
  await user.type(screen.getByPlaceholderText("Say more"), "Slow");
  await user.click(screen.getByRole("button", { name: "Submit" }));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "Survey\nAreas: ui, api\nDetails: Slow",
  );
});
