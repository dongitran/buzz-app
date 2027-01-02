// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callTarget,
  keepPlaces,
} from "../../../features/agent-calls/contracts";
import type { ChannelLauncherProps } from "../../../features/panels/service";
import type { RelayData } from "../../../features/relay/service";
import { CallButton } from "./CallButton";
import { CallPanel } from "./CallPanel";
import examples from "./examples.json";
import { createFocusBack } from "./focus";
import { createPlaces } from "./places";
import { AGENT_IDENTITY, fakeCalls, TICKET, WHERE } from "./testing";

const { relay: origin, channel } = examples.web.join_request;
const place = { relay: origin, channel, agent: WHERE.agent };

const profiles = new Map();
const connection = {
  status: "ready",
  generation: 1,
  origin,
  viewer: WHERE.viewer,
  scope: `${origin}:${WHERE.viewer}`,
  session: {
    profiles: {
      snapshot: () => profiles,
      subscribe: () => () => {},
      ensure: async () => {},
    },
    media: () => undefined,
    channels: { list: () => ({ channels: [] }) },
  },
};
const relay = {
  snapshot: () => connection,
  subscribe: () => () => {},
} as unknown as RelayData;

beforeEach(() => keepPlaces([place]));
afterEach(() => {
  cleanup();
  keepPlaces([]);
});

function panel(fake = fakeCalls(), target = callTarget(channel)) {
  const context = {
    channelId: channel,
    canOpen: () => true,
    open: vi.fn((_target: string) => true),
  };
  const focusBack = createFocusBack();
  const shown = render(
    <CallPanel
      target={target}
      context={context}
      close={() => {}}
      calls={fake.calls}
      relay={relay}
      focusBack={focusBack}
    />,
  );
  const region = () => screen.getByRole("region", { name: "Call with Bee" });
  return { ...fake, ...shown, context, focusBack, region };
}

const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));

async function joined(fake = panel()) {
  await press("Join");
  await act(async () => fake.room.people());
  return fake;
}

describe("the window of a call", () => {
  it("joins when the card opens it, once, and stays as the plain window", async () => {
    const { ask, context } = panel(
      fakeCalls(),
      callTarget(channel, WHERE.agent.pubkey),
    );
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(context.open).toHaveBeenCalledWith(callTarget(channel));
  });

  it("shows who is there and what is said", async () => {
    const { room, region } = await joined();
    await act(async () => {
      room.caption("1", AGENT_IDENTITY, "Good");
      room.caption("1", AGENT_IDENTITY, "Good morning");
    });
    const call = within(region());
    expect(call.getByRole("status")).toHaveTextContent("Bee is listening");
    const people = call.getByRole("list", { name: "People in the call" });
    expect(within(people).getAllByRole("listitem")).toHaveLength(2);
    expect(people).toHaveTextContent("(you)");
    const captions = call.getByRole("log", { name: "Captions" });
    expect(captions).toHaveTextContent("Bee Good morning");
    expect(captions).toHaveAttribute("aria-live", "off");
  });

  it("puts the focus on Leave, and back on the button after leaving", async () => {
    const fake = panel();
    const header = document.createElement("button");
    document.body.append(header);
    fake.focusBack.offer(channel, { current: header });
    await joined(fake);
    expect(screen.getByRole("button", { name: "Leave" })).toHaveFocus();
    await press("Leave");
    expect(header).toHaveFocus();
    expect(fake.region()).toHaveTextContent("You left the call.");
    expect(screen.getByRole("button", { name: "Join" })).toBeVisible();
    header.remove();
  });

  it("mutes, silences and interrupts", async () => {
    const { room } = await joined();
    await press("Mute");
    expect(room.joined.setMuted).toHaveBeenCalledWith(true);
    await press("Unmute");
    await press("Silence Bee");
    expect(screen.getByRole("status")).toHaveTextContent("Bee is silent");
    await press("Let Bee speak");
    await press("Interrupt");
    expect(room.joined.ask).toHaveBeenLastCalledWith(
      AGENT_IDENTITY,
      "meeting.stop",
      "",
    );
  });

  it("says what does not work, and offers the sound that is held back", async () => {
    const { room } = await joined();
    await act(async () => {
      room.report({ type: "trouble", part: "voice", over: false });
      room.report({ type: "ending", in: 60, why: "day" });
      room.blocked(true);
    });
    const alerts = screen.getAllByRole("alert").map((node) => node.textContent);
    expect(alerts.join(" ")).toMatch(/can't speak/);
    expect(alerts.join(" ")).toMatch(/ends in 1 minute/);
    await press("Play sound");
    expect(room.joined.play).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Play sound" })).toBeNull();
  });

  it("says why a call did not start and offers to try again", async () => {
    panel(fakeCalls({ ok: false, error: "full" }));
    await press("Join");
    expect(await screen.findByRole("alert")).toHaveTextContent(/full/i);
    expect(screen.getByRole("button", { name: "Join" })).toBeVisible();
  });

  it("offers nothing to a person who may not call here", () => {
    keepPlaces([]);
    panel();
    expect(screen.getByRole("region")).toHaveTextContent(
      "Calls aren't available in this channel.",
    );
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });
});

function header(rests_until?: number, pressed = false) {
  keepPlaces([{ ...place, rests_until }]);
  const fake = fakeCalls(TICKET);
  fake.room.live.microphone.mockReturnValue(new Promise(() => {}));
  const toggle = vi.fn((_target: string) => {});
  const context = {
    scope: connection.scope,
    viewer: WHERE.viewer,
    channelId: channel,
    channelName: "general",
    relayUrl: origin.replace("https:", "wss:"),
  };
  const launcher: ChannelLauncherProps = {
    context,
    pressed,
    toggle,
    available: () => true,
    canOpen: () => true,
    open: () => true,
  };
  render(
    <CallButton
      {...launcher}
      calls={fake.calls}
      places={createPlaces(async () => null)}
      focusBack={createFocusBack()}
    />,
  );
  return { ...fake, toggle };
}

describe("the button in the channel", () => {
  it("opens the window and joins", async () => {
    const { calls, toggle } = header();
    await press("Call Bee");
    expect(toggle).toHaveBeenCalledWith(callTarget(channel));
    expect(calls.snapshot().phase).toBe("joining");
  });

  it("says until when the agent rests, and does not call", async () => {
    const { calls, toggle } = header(Math.floor(Date.now() / 1000) + 3600);
    await userEvent.click(
      screen.getByRole("button", { name: /^Bee rests until/ }),
    );
    expect(toggle).toHaveBeenCalled();
    expect(calls.snapshot().phase).toBe("idle");
  });

  it("still closes the window while the agent rests", async () => {
    const { toggle } = header(Math.floor(Date.now() / 1000) + 3600, true);
    await userEvent.click(
      screen.getByRole("button", { name: /^Bee rests until/ }),
    );
    expect(toggle).toHaveBeenCalledWith(callTarget(channel));
  });
});
