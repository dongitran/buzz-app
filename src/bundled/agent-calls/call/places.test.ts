import { afterEach, describe, expect, it, vi } from "vitest";
import { placeOf } from "../../../features/agent-calls/contracts";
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
