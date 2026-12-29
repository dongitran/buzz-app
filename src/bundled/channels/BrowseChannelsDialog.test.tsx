import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { idleJoin, type JoinState } from "../../features/relay/channel-join";
import type { RelaySession } from "../../features/relay/session";
import { BrowseChannelsDialog } from "./BrowseChannelsDialog";

afterEach(cleanup);

const entry = (name: string, extra: object = {}) => ({
  id: name,
  name,
  channelType: "stream" as const,
  ...extra,
});

/** A community with its own directory, channel list and join requests. */
function community(read = async () => ({ partial: false })) {
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const directory = [
    entry("alpha", { description: "Already in" }),
    entry("billing", { description: "Invoices and plans" }),
    entry("zebra"),
    entry("old", { archived: true }),
    entry("private chat", { channelType: "solo" }),
  ];
  let list = { channels: [{ id: "alpha" }] };
  let state: JoinState = idleJoin;
  const lifecycle = {
    available: true,
    subscribe,
    joinState: () => state,
    watchJoin: vi.fn(() => () => {}),
    join: vi.fn(),
  };
  return {
    lifecycle,
    joined(id: string) {
      list = { channels: [...list.channels, { id }] };
      changed();
    },
    settle(next: JoinState) {
      state = next;
      changed();
    },
    session: {
      channels: {
        readDirectory: read,
        browseDirectory: () => directory,
        subscribeDirectory: subscribe,
        list: () => list,
        subscribeList: subscribe,
        readMemberCounts: async (ids: readonly string[]) => ({
          counts: new Map(ids.map((id) => [id, id === "zebra" ? 1 : 4])),
          failed: [],
        }),
      },
      channelLifecycle: lifecycle,
    } as unknown as RelaySession,
  };
}

function open(session: RelaySession) {
  const onOpen = vi.fn();
  render(
    <BrowseChannelsDialog
      open
      onOpenChange={() => {}}
      session={session}
      onOpen={onOpen}
      finalFocus={{ current: null }}
    />,
  );
  return onOpen;
}

const names = () =>
  within(screen.getByRole("list", { name: "Channels" }))
    .getAllByRole("listitem")
    .map((row) => within(row).getAllByRole("button")[0]?.textContent);

it("lists what there is to join first and narrows it by name or description", async () => {
  const user = userEvent.setup();
  open(community().session);
  expect(await screen.findByText("1 member")).toBeTruthy();
  expect(names()).toEqual([
    expect.stringContaining("billing"),
    expect.stringContaining("zebra"),
    expect.stringContaining("alpha"),
  ]);
  expect(screen.queryByRole("button", { name: "Join alpha" })).toBeNull();
  await user.type(
    screen.getByRole("searchbox", { name: "Search channels" }),
    "invoices",
  );
  expect(names()).toEqual([expect.stringContaining("billing")]);
});

it("joins from its row and opens the channel once it lists the viewer", async () => {
  const user = userEvent.setup();
  const community_ = community();
  const onOpen = open(community_.session);
  await user.click(screen.getByRole("button", { name: "Join zebra" }));
  expect(community_.lifecycle.join).toHaveBeenCalledExactlyOnceWith("zebra");
  expect(onOpen).not.toHaveBeenCalled();
  community_.joined("zebra");
  await vi.waitFor(() =>
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("zebra"),
  );
});

it("says why a join failed beside the channel", async () => {
  const user = userEvent.setup();
  const community_ = community();
  open(community_.session);
  await user.click(screen.getByRole("button", { name: "Join zebra" }));
  community_.settle({ status: "failed", error: "Invite required" });
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Invite required",
  );
});

it("offers to read the list again after it fails", async () => {
  const user = userEvent.setup();
  const read = vi
    .fn<() => Promise<{ partial: boolean }>>()
    .mockRejectedValueOnce(new Error("Relay read timed out"))
    .mockResolvedValue({ partial: false });
  open(community(read).session);
  expect(await screen.findByRole("alert")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await vi.waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(read).toHaveBeenCalledTimes(2);
});
