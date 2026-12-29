// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import OpenUIBlock from "./OpenUIBlock";

afterEach(cleanup);

const draw = (code: string, send?: (text: string) => Promise<void>) =>
  render(
    <OpenUIBlock
      code={code}
      language="openui-lang"
      reply={send ? { to: "Reviewer", send } : undefined}
    />,
  );

const review = `root = Card([title, verdict, findings, more], "card", "column", "m")
title = CardHeader("Review of change 7", "head 0a1b")
verdict = Callout("warning", "One finding is open", "Fix it first")
findings = Table([Col("ID", rows.id), Col("Problem", rows.problem)])
rows = [{id: "F-01", problem: "The list stops early"}]
more = Accordion([AccordionItem("dispute", "Dispute a finding", [form])])
form = Form("author", send, [which, why])
which = FormControl("Finding you dispute", RadioGroup("which", [one], "F-01"))
one = RadioItem("F-01", "", "F-01")
why = FormControl("Why", Input("why", "What is wrong"))
send = Buttons([Button("Dispute", @ToAssistant("Dispute on change 7"))])`;

it("draws a card and sends a form's answers only once they are confirmed", async () => {
  const user = userEvent.setup();
  const send = vi.fn(async () => {});
  draw(review, send);
  expect(screen.getByText("Review of change 7")).toBeVisible();
  expect(
    screen.getByRole("cell", { name: "The list stops early" }),
  ).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Dispute a finding" }));
  await user.type(screen.getByRole("textbox", { name: "Why" }), "It does not");
  await user.click(screen.getByRole("button", { name: "Dispute" }));
  const dialog = screen.getByRole("alertdialog", { name: "Send this reply?" });
  expect(dialog).toHaveTextContent("@Reviewer Dispute on change 7");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(send).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Dispute" }));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "Dispute on change 7\nFinding you dispute: F-01\nWhy: It does not",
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

it("opens only web addresses", () => {
  draw(`root = Buttons([a, b])
a = Button("Report", @OpenUrl("https://example.org/report"))
b = Button("Trap", @OpenUrl("javascript:alert(1)"))`);
  expect(screen.getByRole("link", { name: "Report" })).toHaveAttribute(
    "href",
    "https://example.org/report",
  );
  expect(screen.queryByText("Trap")).not.toBeInTheDocument();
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
  await user.type(screen.getByRole("textbox", { name: "Details" }), "Slow");
  await user.click(screen.getByRole("button", { name: "Submit" }));
  await user.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledExactlyOnceWith(
    "Survey\nAreas: ui, api\nDetails: Slow",
  );
});
