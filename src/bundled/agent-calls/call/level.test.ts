/** How the ring follows the voice. */
import { describe, expect, it, vi } from "vitest";
import { follower, levelOf } from "./level";

const sound = (amplitude: number) =>
  Float32Array.from({ length: 1024 }, (_, i) => amplitude * Math.sin(i / 5));

describe("the level", () => {
  it("moves with a quiet voice and stands at zero in a quiet room", () => {
    expect(levelOf(sound(0))).toBe(0);
    expect(levelOf(sound(0.001))).toBe(0);
    expect(levelOf(sound(0.02))).toBeGreaterThan(0.2);
    expect(levelOf(sound(1))).toBe(1);
  });

  it("is drawn while it changes, and not while nothing is said", () => {
    const drawn = vi.fn();
    const measured = follower(drawn, () => {});
    for (let i = 0; i < 20; i++) measured(0);
    expect(drawn).not.toHaveBeenCalled();
    measured(0.8);
    expect(drawn).toHaveBeenLastCalledWith(0.6);
    for (let i = 0; i < 60; i++) measured(0);
    expect(drawn).toHaveBeenLastCalledWith(0);
    drawn.mockClear();
    for (let i = 0; i < 20; i++) measured(0);
    expect(drawn).not.toHaveBeenCalled();
  });

  it("tells speech from a click, and notices when it ends", () => {
    const speech = vi.fn();
    const measured = follower(() => {}, speech);
    measured(1);
    for (let i = 0; i < 20; i++) measured(0);
    expect(speech).not.toHaveBeenCalled();
    for (let i = 0; i < 10; i++) measured(0.8);
    expect(speech).toHaveBeenLastCalledWith(true);
    for (let i = 0; i < 40; i++) measured(0);
    expect(speech).toHaveBeenLastCalledWith(false);
    expect(speech).toHaveBeenCalledTimes(2);
  });
});
