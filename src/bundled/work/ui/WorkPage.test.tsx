// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WorkController } from "../data/controller";
import type { WorkLink } from "../model/link";
import { ChannelTasks } from "./ChannelTasks";
import {
  BEA,
  fakeController,
  ME,
  OPS,
  renderWork,
  restoreBrowser,
  SCOUT,
  stubBrowser,
  task,
  uuid,
} from "./work-fixtures";
import { WorkPage } from "./WorkPage";

beforeEach(stubBrowser);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreBrowser();
});

function renderPage(
  fake: ReturnType<typeof fakeController>,
  route: WorkLink = {},
) {
  return renderWork(
    <WorkPage
      controller={fake.controller}
      viewer={ME}
      route={route}
      onRoute={vi.fn()}
      onOpenThread={vi.fn()}
    />,
  );
}

/** The page with its address kept, as the app keeps it. */
function Routed({ controller }: { controller: WorkController }) {
  const [route, setRoute] = useState<WorkLink>({});
  return (
    <WorkPage
      controller={controller}
      viewer={ME}
      route={route}
      onRoute={setRoute}
      onOpenThread={vi.fn()}
    />
  );
}

const column = (name: string) => screen.getByRole("region", { name });
const scout = { pubkey: SCOUT, agent: true };

it("puts tasks in their status column and filters the unassigned ones", async () => {
  const user = userEvent.setup({ delay: null });
  renderPage(
    fakeController({
      tasks: [
        task(1, "Write notes"),
        task(2, "Fix build", {
          status: "in_progress",
          assignee: { pubkey: ME, agent: false },
        }),
      ],
    }),
  );

  expect(within(column("Todo")).getByText("Write notes")).toBeVisible();
  expect(within(column("In progress")).getByText("Fix build")).toBeVisible();

  await user.click(screen.getByRole("combobox", { name: "Assignee" }));
  await user.click(await screen.findByRole("option", { name: "Unassigned" }));

  expect(screen.queryByText("Fix build")).not.toBeInTheDocument();
  expect(screen.getByText("Write notes")).toBeVisible();
});

it("asks before a move would send to the agent, and obeys the answer", async () => {
  const user = userEvent.setup({ delay: null });
  const parked = task(1, "Review", { status: "backlog", assignee: scout });
  const fake = fakeController({ tasks: [parked] });
  renderPage(fake);

  const moveToTodo = async () => {
    await user.click(screen.getByRole("button", { name: "Move Review" }));
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Todo" }),
    );
    return screen.findByRole("alertdialog", { name: "Send to agent?" });
  };
  await user.click(
    within(await moveToTodo()).getByRole("button", { name: "Cancel" }),
  );
  expect(fake.run).not.toHaveBeenCalled();
  await user.click(
    within(await moveToTodo()).getByRole("button", { name: "Move only" }),
  );
  expect(fake.run).toHaveBeenLastCalledWith(parked, {
    kind: "move",
    status: "todo",
    send: false,
  });
  expect(fake.textEditedByOther).not.toHaveBeenCalled();

  await user.click(
    within(await moveToTodo()).getByRole("button", { name: "Send" }),
  );
  expect(fake.run).toHaveBeenLastCalledWith(parked, {
    kind: "move",
    status: "todo",
    send: true,
  });
});

it("treats a card dragged to another column like its menu move", async () => {
  const user = userEvent.setup({ delay: null });
  const parked = task(1, "Review", { status: "backlog", assignee: scout });
  const fake = fakeController({ tasks: [parked] });
  renderPage(fake);
  // jsdom lays nothing out: put the columns side by side, 200 px each.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const column = this.closest("[data-status]");
      const columns = [...document.querySelectorAll("[data-status]")];
      return column
        ? new DOMRect(columns.indexOf(column) * 200, 0, 200, 500)
        : new DOMRect(0, 0, 1400, 500);
    },
  );
  const pointer = (target: Element | Document, type: string, x: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        button: 0,
        clientX: x,
        clientY: 100,
      }),
    );

  // dnd-kit swallows clicks for 50 ms after a drop: run that timer at once.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  act(() => {
    pointer(screen.getByText("Review"), "pointerdown", 100);
    pointer(document, "pointermove", 300);
    pointer(document, "pointerup", 300);
    vi.advanceTimersByTime(50);
  });
  vi.useRealTimers();

  const dialog = screen.getByRole("alertdialog", { name: "Send to agent?" });
  expect(fake.run).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole("button", { name: "Move only" }));
  expect(fake.run).toHaveBeenCalledWith(parked, {
    kind: "move",
    status: "todo",
    send: false,
  });
});

it("shows text someone else wrote before it goes to the agent", async () => {
  const user = userEvent.setup({ delay: null });
  const unsent = task(1, "Deploy", {
    assignee: scout,
    description: "Drop the database first.",
    seq: 1,
  });
  const fake = fakeController({ tasks: [unsent] });
  fake.textEditedByOther.mockResolvedValue(BEA);
  renderPage(fake);

  await user.click(screen.getByRole("button", { name: "Send" }));
  const review = await screen.findByRole("dialog", {
    name: "Review before sending",
  });
  expect(review).toHaveTextContent("Bea last changed");
  expect(review).toHaveTextContent("Drop the database first.");
  await user.click(within(review).getByRole("button", { name: "Cancel" }));
  expect(fake.run).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Send" }));
  await user.click(
    within(
      await screen.findByRole("dialog", { name: "Review before sending" }),
    ).getByRole("button", { name: "Send" }),
  );
  expect(fake.run).toHaveBeenCalledWith(unsent, { kind: "send" });
});

it("says when the community can't hold tasks and offers no new one", () => {
  renderPage(fakeController({ status: "unsupported", channels: [] }));

  expect(
    screen.getByText("Work isn't available in this community"),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "New task" })).toBeDisabled();
});

it("locks every change in a channel the viewer can only read", async () => {
  const review = task(1, "Audit", { status: "in_review", assignee: scout });
  const fake = fakeController({
    channels: [{ id: OPS, name: "ops", writable: false }],
    tasks: [review],
  });
  renderPage(fake, { channelId: OPS, taskId: review.id });

  expect(screen.getByRole("button", { name: "New task" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Move Audit" }),
  ).not.toBeInTheDocument();
  const panel = screen.getByRole("complementary", { name: "Task" });
  expect(within(panel).getByRole("button", { name: "Approve" })).toBeDisabled();
  expect(
    within(panel).getByRole("button", { name: "Request changes" }),
  ).toBeDisabled();
  expect(within(panel).getByRole("textbox", { name: "Title" })).toBeDisabled();
  expect(
    within(panel).queryByRole("button", { name: "Delete task" }),
  ).not.toBeInTheDocument();
});

it("saves an edit against the version it was started on", async () => {
  const user = userEvent.setup({ delay: null });
  const first = task(1, "Draft", { description: "v1" });
  const fake = fakeController({ tasks: [first] });
  renderPage(fake, { channelId: OPS, taskId: first.id });

  const title = screen.getByRole("textbox", { name: "Title" });
  await user.type(title, " the plan");
  // Someone else changes the description while the title is being typed.
  const newer = {
    ...first,
    eventId: "f".repeat(64),
    content: { ...first.content, description: "v2" },
  };
  act(() => fake.set({ tasks: [newer] }));
  await user.click(screen.getByRole("button", { name: "Save changes" }));

  expect(fake.run).toHaveBeenCalledWith(first, {
    kind: "edit",
    patch: { title: "Draft the plan", description: undefined },
  });
});

it("shows someone else's change to the same text before replacing it", async () => {
  const user = userEvent.setup({ delay: null });
  const first = task(1, "Draft");
  const fake = fakeController({ tasks: [first] });
  renderPage(fake, { channelId: OPS, taskId: first.id });

  await user.type(screen.getByRole("textbox", { name: "Title" }), " mine");
  const theirs = { ...first, title: "Theirs", eventId: "f".repeat(64) };
  act(() => fake.set({ tasks: [theirs] }));

  expect(screen.getByText(/changed the title to: Theirs/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Replace theirs" }));
  expect(fake.run).toHaveBeenCalledWith(theirs, {
    kind: "edit",
    patch: { title: "Draft mine", description: undefined },
  });
});

it("restores a deleted task from its panel", async () => {
  const user = userEvent.setup({ delay: null });
  const fake = fakeController(
    {},
    {
      watch: () => {
        const read = {
          state: "deleted",
          id: task(1, "").id,
          channelId: OPS,
          eventId: "e".repeat(64),
          by: BEA,
          at: 1,
        } as const;
        return {
          snapshot: () => read,
          subscribe: () => () => {},
          retry: () => {},
        };
      },
    },
  );
  renderPage(fake, { channelId: OPS, taskId: task(1, "").id });

  await user.click(screen.getByRole("button", { name: "Restore" }));

  expect(fake.restore).toHaveBeenCalledWith(OPS, task(1, "").id);
});

it("offers to try again when a task couldn't be read", async () => {
  const user = userEvent.setup({ delay: null });
  const failed = { state: "failed" } as const;
  const retry = vi.fn();
  const fake = fakeController(
    {},
    {
      watch: () => ({
        snapshot: () => failed,
        subscribe: () => () => {},
        retry,
      }),
    },
  );
  renderPage(fake, { channelId: OPS, taskId: task(1, "").id });

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(retry).toHaveBeenCalled();
});

it("moves focus into a task as it opens and back to its card as it closes", async () => {
  const user = userEvent.setup({ delay: null });
  const fake = fakeController({
    tasks: [task(1, "Write notes"), task(2, "Fix build")],
  });
  renderWork(<Routed controller={fake.controller} />);
  const card = () => screen.getByRole("button", { name: "Fix build" });

  card().focus();
  await user.keyboard("{Enter}");
  const panel = screen.getByRole("complementary", { name: "Task" });
  expect(panel).toHaveFocus();

  await user.click(within(panel).getByRole("button", { name: "Close task" }));
  expect(card()).toHaveFocus();
});

it("returns focus to the card from a channel's task", async () => {
  const user = userEvent.setup({ delay: null });
  const fake = fakeController({ tasks: [task(1, "Write notes")] });
  renderWork(
    <ChannelTasks
      controller={fake.controller}
      viewer={ME}
      channelId={OPS}
      onOpenThread={vi.fn()}
    />,
  );

  await user.click(screen.getByRole("button", { name: "Write notes" }));
  expect(screen.getByRole("region", { name: "Task" })).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Back to board" }));
  expect(screen.getByRole("button", { name: "Write notes" })).toHaveFocus();
});

it("offers the first task of an empty board, starting at its title", async () => {
  const user = userEvent.setup({ delay: null });
  renderPage(fakeController());

  await user.click(screen.getByRole("button", { name: "Create a task" }));

  const form = await screen.findByRole("dialog", { name: "New task" });
  await vi.waitFor(() =>
    expect(within(form).getByRole("textbox", { name: "Title" })).toHaveFocus(),
  );
});

it("starts a new task at the channel when there is a choice", async () => {
  const user = userEvent.setup({ delay: null });
  renderPage(
    fakeController({
      channels: [
        { id: OPS, name: "ops", writable: true },
        { id: uuid(9), name: "dev", writable: true },
      ],
      tasks: [task(1, "Write notes")],
    }),
  );

  await user.click(screen.getByRole("button", { name: "New task" }));

  const form = await screen.findByRole("dialog", { name: "New task" });
  await vi.waitFor(() =>
    expect(
      within(form).getByRole("combobox", { name: "Channel" }),
    ).toHaveFocus(),
  );
});

it("offers to load the tasks again when they couldn't load", async () => {
  const user = userEvent.setup({ delay: null });
  const retry = vi.fn();
  renderPage(
    fakeController({ status: "error", error: "Connection lost" }, { retry }),
  );

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(retry).toHaveBeenCalled();
});

it("puts the focus on the task just created", async () => {
  const user = userEvent.setup({ delay: null });
  renderWork(<Routed controller={fakeController().controller} />);

  await user.click(screen.getByRole("button", { name: "New task" }));
  await user.type(
    await screen.findByRole("textbox", { name: "Title" }),
    "Check the backup",
  );
  await user.click(screen.getByRole("button", { name: "Create task" }));

  const panel = await screen.findByRole("complementary", { name: "Task" });
  // The closing dialog's own focus return has happened by then.
  await vi.waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(panel).toHaveFocus();
});

it("offers a channel's first task only where one can be added", async () => {
  const user = userEvent.setup({ delay: null });
  const fake = fakeController();
  renderWork(
    <ChannelTasks
      controller={fake.controller}
      viewer={ME}
      channelId={OPS}
      onOpenThread={vi.fn()}
    />,
  );

  await user.click(screen.getByRole("button", { name: "Create a task" }));
  expect(await screen.findByRole("dialog", { name: "New task" })).toBeVisible();

  act(() =>
    fake.set({ channels: [{ id: OPS, name: "ops", writable: false }] }),
  );
  expect(
    screen.queryByRole("button", { name: "Create a task" }),
  ).not.toBeInTheDocument();
});

it("says a stop went out only when it did", async () => {
  const user = userEvent.setup({ delay: null });
  const busy = task(1, "Audit", { assignee: scout });
  const fake = fakeController({ tasks: [busy] });
  renderPage(fake, { channelId: OPS, taskId: busy.id });
  const panel = screen.getByRole("complementary", { name: "Task" });
  const stop = () =>
    user.click(within(panel).getByRole("button", { name: "Stop" }));

  await stop();
  expect(screen.queryByText(/Stop sent/)).not.toBeInTheDocument();

  fake.run.mockResolvedValue({ ok: true, task: busy, stopSent: true });
  await stop();
  expect(await screen.findByText(/Stop sent/)).toBeVisible();
});

it("saves a due date against the task as it was when typing began", async () => {
  const before = task(1, "Audit");
  const fake = fakeController({ tasks: [before] });
  renderPage(fake, { channelId: OPS, taskId: before.id });
  const due = screen.getByLabelText("Due date");

  fireEvent.change(due, { target: { value: "2027-01-20" } });
  act(() =>
    fake.set({
      tasks: [
        { ...task(1, "Audit", { due: "2027-01-05" }), eventId: "f".repeat(64) },
      ],
    }),
  );
  fireEvent.blur(due);

  await vi.waitFor(() =>
    expect(fake.run).toHaveBeenCalledWith(before, {
      kind: "edit",
      patch: { due: "2027-01-20" },
    }),
  );
});

it("says on a card when its assignee left the channel", () => {
  renderPage(
    fakeController({
      channels: [{ id: OPS, name: "ops", writable: true, members: [ME] }],
      tasks: [task(1, "Audit", { assignee: scout })],
    }),
  );

  expect(
    within(screen.getByRole("article", { name: "Audit" })).getByText(
      "Not in this channel",
    ),
  ).toBeVisible();
});
