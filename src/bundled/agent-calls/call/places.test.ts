import { afterEach, describe, expect, it, vi } from "vitest";
import { placesOf } from "../../../features/agent-calls/contracts";
import examples from "./examples.json";
import type { Places } from "./host";
import { createPlaces } from "./places";

const { relay, channel } = examples.web.join_request;
const answer: Places = examples.web.places_without_quota;
const MINUTE = 60_000;

function book() {
  let now = 0;
  const ask = vi.fn(async (): Promise<Places | null> => answer);
  const places = createPlaces(ask, () => now);
  const later = (ms: number) => {
    now += ms;
  };
  return { ask, places, later };
}

const placeOf = (origin: string, id: string) => placesOf(origin, id)[0];

describe("where the person can call", () => {
  let made: ReturnType<typeof book> | undefined;
  afterEach(() => made?.places.forget());

  it("is asked once after signing in, with when the agent rests", async () => {
    made = book();
    made.places.signedIn("a");
    made.places.signedIn("a");
    await vi.waitFor(() =>
      expect(placeOf(relay, channel)?.rests_until).toBe(1798799400),
    );
    expect(made.ask).toHaveBeenCalledTimes(1);
  });

  it("is asked again when an old answer is about an opened channel", async () => {
    made = book();
    made.places.signedIn("a");
    await vi.waitFor(() => expect(placeOf(relay, channel)).toBeDefined());
    made.later(9 * MINUTE);
    made.places.look(relay, channel);
    made.later(2 * MINUTE);
    made.places.look(relay, "a channel without an agent");
    expect(made.ask).toHaveBeenCalledTimes(1);
    made.places.look(relay, channel);
    expect(made.ask).toHaveBeenCalledTimes(2);
  });

  it("lists each agent of a channel once, as the same list until it changes", async () => {
    made = book();
    const [place] = answer.places;
    if (!place) throw new Error("The example has no place");
    const dot = { ...place, agent: { pubkey: "5".repeat(64), name: "Dot" } };
    made.ask.mockResolvedValueOnce({
      places: [place, dot, place, { ...place, channel: "elsewhere" }],
      minutes_left: 60,
    });
    made.places.signedIn("a");
    await vi.waitFor(() => expect(placesOf(relay, channel)).toHaveLength(2));
    expect(placesOf(relay, channel)).toBe(placesOf(relay, channel));
  });

  it("is asked again for a close look, and kept when no answer comes", async () => {
    made = book();
    made.places.signedIn("a");
    await vi.waitFor(() => expect(placeOf(relay, channel)).toBeDefined());
    made.later(10_000);
    made.places.refresh();
    expect(made.ask).toHaveBeenCalledTimes(1);
    made.later(6_000);
    made.ask.mockRejectedValueOnce(new Error("offline"));
    made.places.refresh();
    await vi.waitFor(() => expect(made?.ask).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(placeOf(relay, channel)).toBeDefined();
  });

  it("is forgotten for another account, and empty without a service", async () => {
    made = book();
    made.places.signedIn("a");
    await vi.waitFor(() => expect(placeOf(relay, channel)).toBeDefined());
    made.ask.mockResolvedValueOnce(null);
    made.places.signedIn("b");
    expect(placeOf(relay, channel)).toBeUndefined();
    await Promise.resolve();
    expect(placeOf(relay, channel)).toBeUndefined();
  });
});
