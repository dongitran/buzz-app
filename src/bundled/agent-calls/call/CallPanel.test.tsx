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
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callTarget,
  keepPlaces,
} from "../../../features/agent-calls/contracts";
import type { RelayData } from "../../../features/relay/service";
import { CallPanel } from "./CallPanel";
import examples from "./examples.json";
import { createFocusBack } from "./focus";
import { createPlaces } from "./places";
import {
  AGENT_IDENTITY,
  fakeCalls,
  fakeSession,
  STRANGER,
  TICKET,
  WHERE,
  YOU,
} from "./testing";

const { relay: origin, channel } = examples.web.join_request;
const place = { relay: origin, channel, agent: WHERE.agent };

const DOT = { pubkey: "5".repeat(64), name: "Dot" };
const dot = { relay: origin, channel, agent: DOT };
const connection = {
  status: "ready",
  generation: 1,
  origin,
  viewer: WHERE.viewer,
  scope: `${origin}:${WHERE.viewer}`,
  session: fakeSession({ names: { [STRANGER.split(":")[0] ?? ""]: "Mai" } }),
};
const relay = {
  snapshot: () => connection,
  subscribe: () => () => {},
} as unknown as RelayData;

beforeEach(() => keepPlaces([place], 32));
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
      book={createPlaces(async () => null)}
      focusBack={focusBack}
    />,
  );
  const region = () => screen.getByRole("region", { name: "Call with Bee" });
  return { ...fake, ...shown, context, focusBack, region };
}

const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const button = (name: string) => screen.queryByRole("button", { name });

async function joined(fake = panel()) {
  await press("Call Bee");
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

  it("shows what is said, naming each speaker once for what follows", async () => {
    const { room, region } = await joined();
    await act(async () => {
      room.caption("1", AGENT_IDENTITY, "Good");
      room.caption("1", AGENT_IDENTITY, "Good morning.");
      room.caption("2", AGENT_IDENTITY, "How are you?");
      room.caption("3", YOU, "Well.");
    });
    const call = within(region());
    expect(call.getByRole("status")).toHaveTextContent("Bee is listening");
    const captions = call.getByRole("log", { name: "Captions" });
    expect(captions).toHaveTextContent("Bee Good morning.How are you?");
    expect(within(captions).getAllByText("Bee")).toHaveLength(1);
    expect(captions).toHaveAttribute("aria-live", "off");
  });

  it("brings the newest words back once somebody has scrolled up", async () => {
    const { room } = await joined();
    await act(async () => room.caption("1", AGENT_IDENTITY, "Good"));
    const captions = screen.getByRole("log", { name: "Captions" });
    expect(button("Latest")).toBeNull();
    // The test's page has no layout of its own.
    Object.defineProperty(captions, "scrollHeight", { value: 900 });
    fireEvent.scroll(captions, { target: { scrollTop: 100 } });
    await press("Latest");
    expect(captions.scrollTop).toBe(900);
    expect(button("Latest")).toBeNull();
  });

  it("lists the people only when somebody else is there", async () => {
    const { room, region } = await joined();
    const people = () =>
      within(region()).queryByRole("list", { name: "People in the call" });
    expect(people()).toBeNull();
    await act(async () => room.people("listening", [STRANGER]));
    const list = people();
    expect(list).toHaveTextContent("(you)");
    expect(list).toHaveTextContent("Mai");
    // The agent is named above, once.
    expect(list).not.toHaveTextContent("Bee");
  });

  it("puts the focus on Mute, and back on the button after leaving", async () => {
    const fake = panel();
    const header = document.createElement("button");
    document.body.append(header);
    fake.focusBack.offer(channel, { current: header });
    await joined(fake);
    expect(screen.getByRole("button", { name: "Mute" })).toHaveFocus();
    await press("Leave");
    expect(header).toHaveFocus();
    expect(fake.region()).toHaveTextContent("You left the call.");
    expect(button("Call again")).toBeVisible();
    expect(fake.region()).toHaveTextContent("minutes of calls left today.");
    expect(button("Call another agent")).toBeNull();
    header.remove();
  });

  it("mutes, silences and interrupts", async () => {
    const { room } = await joined();
    // Nothing to interrupt while the agent listens; the button stays.
    expect(button("Interrupt")).toHaveAttribute("aria-disabled", "true");
    await press("Interrupt");
    expect(room.joined.ask).not.toHaveBeenCalled();
    await act(async () => room.people("speaking"));
    await press("Mute");
    expect(room.microphone.setMuted).toHaveBeenCalledWith(true);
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

  it("offers to ask words that were left out, under the captions", async () => {
    const { room, region } = await joined();
    room.joined.ask.mockResolvedValue("ok");
    await act(async () =>
      room.report({ type: "left_out", id: "l1", text: "dự báo thời tiết" }),
    );
    const log = within(region()).getByRole("log", { name: "Captions" });
    expect(log).toHaveTextContent("dự báo thời tiết");
    await press("Ask Bee this");
    expect(button("Ask Bee this")).toBeNull();
    expect(log).toHaveTextContent("dự báo thời tiết");
  });

  it("keeps a screen reader from talking while the microphone is open", async () => {
    const { room, region } = await joined();
    const status = () => within(region()).getByRole("status");
    expect(status()).toHaveAttribute("aria-live", "off");
    await press("Mute");
    expect(status()).not.toHaveAttribute("aria-live");
    expect(status()).toHaveTextContent("You're muted");
    await act(async () => room.speaks(true));
    // The line says it already.
    expect(within(region()).queryByText("You're muted.")).toBeNull();
    await act(async () => room.people("speaking"));
    expect(within(region()).getByText("You're muted.")).toBeInTheDocument();
  });

  it("draws the ring from the level without rendering again", async () => {
    const { room } = await joined();
    const ring = screen.getByRole("button", { name: "Mute" }).parentElement;
    const before = document.body.innerHTML;
    room.level(0.6);
    expect(ring?.style.getPropertyValue("--level")).toBe("0.6");
    expect(document.body.innerHTML.replace(' style="--level: 0.6;"', "")).toBe(
      before,
    );
  });

  it("has Mute from the first moment", async () => {
    const fake = panel();
    fake.room.live.microphone.mockReturnValue(new Promise(() => {}));
    await press("Call Bee");
    await press("Mute");
    expect(screen.getByRole("button", { name: "Unmute" })).toBeVisible();
    expect(fake.calls.snapshot().muted).toBe(true);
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
    await press("Call Bee");
    expect(await screen.findByRole("alert")).toHaveTextContent(/full/i);
    expect(button("Call again")).toBeVisible();
  });

  it("offers the same agent again and the list of the others after a call", async () => {
    keepPlaces([place, dot], 12);
    const fake = fakeCalls({ ...TICKET, agent: DOT });
    panel(fake, callTarget(channel, DOT.pubkey));
    await vi.waitFor(() =>
      expect(fake.ask).toHaveBeenCalledWith(origin, channel, DOT.pubkey),
    );
    await act(async () => fake.room.close("deleted"));
    expect(screen.getByRole("region", { name: "Call with Dot" })).toBeVisible();
    await press("Call another agent");
    expect(
      screen.getByRole("dialog", { name: "Call an agent" }),
    ).toHaveTextContent("12 minutes of calls left today.");
    await press("Call Bee");
    expect(fake.calls.snapshot().where?.agent.name).toBe("Bee");
  });

  it("asks whom to call while several can be and nobody was picked", () => {
    keepPlaces([place, dot]);
    panel();
    expect(button("Call an agent")).toBeVisible();
    expect(button("Call Bee")).toBeNull();
  });

  it("offers nothing to a person who may not call here", () => {
    keepPlaces([]);
    panel();
    expect(screen.getByRole("region")).toHaveTextContent(
      "Calls aren't available in this channel.",
    );
    expect(button("Call Bee")).toBeNull();
  });
});
