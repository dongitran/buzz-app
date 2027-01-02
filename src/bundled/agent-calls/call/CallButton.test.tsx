// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callTarget,
  keepPlaces,
  type Place,
} from "../../../features/agent-calls/contracts";
import type { ChannelLauncherProps } from "../../../features/panels/service";
import type { RelayData } from "../../../features/relay/service";
import type { RelaySession } from "../../../features/relay/session";
import { CallButton } from "./CallButton";
import examples from "./examples.json";
import { createFocusBack } from "./focus";
import { createPlaces } from "./places";
import { fakeCalls, fakeSession, TICKET, WHERE } from "./testing";

const { relay: origin, channel } = examples.web.join_request;
const MAI = "b".repeat(64);

const place = (key: string, name: string, more: Partial<Place> = {}) => ({
  relay: origin,
  channel,
  agent: { pubkey: key.repeat(64), name },
  ...more,
});
const bee = { ...place("1", "Bee"), agent: WHERE.agent };

afterEach(() => {
  cleanup();
  keepPlaces([]);
});

function header({
  places = [bee] as Place[],
  minutes = 32,
  session = fakeSession() as RelaySession,
  fake = fakeCalls(),
  pressed = false,
} = {}) {
  keepPlaces(places, minutes);
  fake.room.live.microphone.mockReturnValue(new Promise(() => {}));
  const toggle = vi.fn((_target: string) => {});
  const connection = { origin, viewer: WHERE.viewer, session };
  const relay = {
    snapshot: () => connection,
    subscribe: () => () => {},
  } as unknown as RelayData;
  const launcher: ChannelLauncherProps = {
    context: {
      scope: `${origin}:${WHERE.viewer}`,
      viewer: WHERE.viewer,
      channelId: channel,
      channelName: "general",
      relayUrl: origin.replace("https:", "wss:"),
    },
    pressed,
    toggle,
    available: () => true,
    canOpen: () => true,
    open: () => true,
  };
  render(
    <CallButton
      {...launcher}
      relay={relay}
      calls={fake.calls}
      places={createPlaces(async () => null)}
      focusBack={createFocusBack()}
    />,
  );
  return { ...fake, toggle };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const open = () => userEvent.click(button("Call an agent"));
const list = () => screen.getByRole("dialog", { name: "Call an agent" });
const group = (name: string) => within(list()).getByRole("group", { name });

describe("the button in the channel", () => {
  it("loads what a call needs as soon as the list is open", async () => {
    const { room } = header();
    expect(room.live.prepare).not.toHaveBeenCalled();
    await open();
    expect(room.live.prepare).toHaveBeenCalled();
  });

  it("opens the list with one agent, and calls only whom is picked in it", async () => {
    const { calls, ask, room, toggle } = header();
    await open();
    expect(within(list()).getAllByRole("button")).toHaveLength(1);
    expect(ask).not.toHaveBeenCalled();
    expect(room.live.microphone).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(button("Call Bee")).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    expect(calls.snapshot()).toMatchObject({
      phase: "joining",
      where: { agent: WHERE.agent },
    });
    expect(toggle).toHaveBeenCalledWith(callTarget(channel));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("tells the person's agents from the others, and two of one name apart", async () => {
    const session = fakeSession({
      names: { [MAI]: "Mai" },
      owners: { ["2".repeat(64)]: WHERE.viewer, ["3".repeat(64)]: MAI },
    });
    header({
      session,
      places: [place("3", "Bee"), place("2", "Bee"), place("4", "Cleo")],
    });
    await open();
    const yours = within(group("Your agents")).getByRole("button");
    expect(yours).toHaveAccessibleName("Call Bee");
    expect(yours).not.toHaveAccessibleDescription();
    const [mais, cleo] = within(group("Other agents")).getAllByRole("button");
    expect(mais).toHaveAccessibleDescription("Mai’s agent");
    expect(cleo).toHaveAccessibleName("Call Cleo");
    expect(cleo).not.toHaveAccessibleDescription();
  });

  it("says what each agent is good at, before whose it is", async () => {
    const session = fakeSession({
      names: { [MAI]: "Mai" },
      owners: { ["2".repeat(64)]: MAI },
      about: { ["2".repeat(64)]: "Explains step by step,\nwith drawings" },
    });
    header({ session, places: [place("2", "Dot")] });
    await open();
    expect(button("Call Dot")).toHaveAccessibleDescription(
      "Explains step by step, with drawingsMai’s agent",
    );
    // The minutes of today stand beside the title.
    expect(within(list()).getByRole("heading").parentElement).toHaveTextContent(
      "32 minutes of calls left today.",
    );
  });

  it("says who rests and who is in a call, and offers to join that one", async () => {
    const later = Math.floor(Date.now() / 1000) + 3600;
    const { calls } = header({
      session: fakeSession({ names: { [MAI]: "Mai" } }),
      places: [
        place("2", "Dot", { call: { started: 1, people: [MAI] } }),
        place("3", "Echo", { rests_until: later }),
      ],
    });
    await open();
    expect(button("Call Echo")).toBeDisabled();
    expect(button("Call Echo")).toHaveAccessibleDescription(/^rests until /);
    const dot = button("Join the call with Dot");
    expect(dot).toHaveAccessibleDescription("Mai is in a call");
    await userEvent.click(dot);
    expect(calls.snapshot().where?.agent.name).toBe("Dot");
  });

  it("offers no call once the time for today is used up", async () => {
    header({ minutes: 0 });
    await open();
    expect(button("Call Bee")).toBeDisabled();
    expect(list()).toHaveTextContent("Your time for calls today is used up.");
  });

  it("counts the agents of the channel that cannot be called", async () => {
    const other = "5".repeat(64);
    header({
      session: fakeSession({
        agents: [other, WHERE.agent.pubkey],
        members: [other, MAI, WHERE.agent.pubkey],
      }),
    });
    await open();
    expect(list()).toHaveTextContent("1 other agent here can’t take calls.");
    expect(list()).toHaveTextContent("32 minutes of calls left today.");
  });

  it("has a search from the eighth agent on, which finds names without their marks", async () => {
    const names = ["Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hà"];
    const seven = names.map((name, n) => place(`${n}`, name));
    const { calls } = header({ places: seven });
    await open();
    expect(screen.queryByRole("searchbox")).toBeNull();
    act(() => keepPlaces([...seven, place("8", "Ida")], 32));
    const search = screen.getByRole("searchbox", { name: "Find an agent" });
    await userEvent.type(search, "ha");
    expect(
      within(list()).getByRole("button", { name: /^Call/ }),
    ).toHaveTextContent("Hà");
    await userEvent.keyboard("{Enter}");
    expect(calls.snapshot().where?.agent.name).toBe("Hà");
  });

  it("moves among the agents with the arrows, Home and End", async () => {
    header({ places: [bee, place("2", "Cleo"), place("3", "Dot")] });
    await open();
    await vi.waitFor(() => expect(button("Call Bee")).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(button("Call Cleo")).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(button("Call Dot")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(button("Call Bee")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("Call an agent")).toHaveFocus();
  });

  it("drops an agent that is gone while the list is open", async () => {
    header({ places: [bee, place("2", "Dot")] });
    await open();
    act(() => keepPlaces([bee], 32));
    expect(screen.queryByRole("button", { name: "Call Dot" })).toBeNull();
    expect(button("Call Bee")).toBeEnabled();
  });

  it("says which call a pick leaves, when one is on in another channel", async () => {
    const fake = fakeCalls(TICKET);
    fake.calls.join({ ...WHERE, channelId: "elsewhere", channelName: "work" });
    header({ fake });
    await open();
    expect(list()).toHaveTextContent(
      "You’re in a call with Bee in #work. Calling someone else leaves it.",
    );
  });

  it("shows and hides the window while a call of the channel is on", async () => {
    const fake = fakeCalls(TICKET);
    fake.room.live.microphone.mockReturnValue(new Promise(() => {}));
    fake.calls.join({ ...WHERE, channelId: channel });
    const { toggle } = header({ fake, pressed: true });
    await open();
    expect(toggle).toHaveBeenCalledWith(callTarget(channel));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("Call an agent")).toHaveAttribute("aria-pressed", "true");
    expect(button("Call an agent")).not.toHaveAttribute("aria-haspopup");
  });
});
