// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ChannelMessage } from "../../../features/relay/contracts";
import { CreateFromMessage } from "./CreateFromMessage";
import {
  fakeController,
  ME,
  OPS,
  renderWork,
  restoreBrowser,
  stubBrowser,
  task,
} from "./work-fixtures";

beforeEach(stubBrowser);
afterEach(() => {
  cleanup();
  restoreBrowser();
});

// A reply, so its task belongs to the thread, not to this message.
const message = {
  id: "2".repeat(64),
  threadRootId: "1".repeat(64),
  channelId: OPS,
  content: "Rotate the keys\nbefore Friday",
} as ChannelMessage;

function renderAction(fake: ReturnType<typeof fakeController>) {
  const close = vi.fn();
  const onOpenTask = vi.fn();
  renderWork(
    <CreateFromMessage
      controller={fake.controller}
      viewer={ME}
      message={message}
      close={close}
      onOpenTask={onOpenTask}
    />,
  );
  return { close, onOpenTask };
}

it("opens the task the thread already has instead of making another", async () => {
  const existing = task(1, "Keys");
  const fake = fakeController(
    {},
    { findByRoot: async () => ({ state: "live", task: existing }) },
  );
  const { close, onOpenTask } = renderAction(fake);

  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(onOpenTask).toHaveBeenCalledExactlyOnceWith(OPS, existing.id);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("makes a task for the message's thread, filled in from the message", async () => {
  const user = userEvent.setup({ delay: null });
  const fake = fakeController();
  const { onOpenTask } = renderAction(fake);

  expect(await screen.findByRole("textbox", { name: "Title" })).toHaveValue(
    "Rotate the keys",
  );
  await user.click(screen.getByRole("button", { name: "Create task" }));

  expect(fake.create).toHaveBeenCalledWith({
    channelId: OPS,
    title: "Rotate the keys",
    description: "Rotate the keys\nbefore Friday",
    status: "todo",
    priority: "none",
    source: { messageId: message.id, threadRootId: message.threadRootId },
  });
  expect(onOpenTask).toHaveBeenCalledWith(OPS, task(9, "New").id);
});
