/** Words that were heard and not taken as meant for the agent. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_IDENTITY, fakeCalls, WHERE, YOU } from "./testing";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);
const TV = "và bây giờ là dự báo thời tiết";

async function inCall() {
  const fake = fakeCalls();
  fake.calls.join(WHERE);
  await settle();
  fake.room.people();
  const texts = () => fake.calls.snapshot().captions.map((item) => item.text);
  const leftOut = (id: string, text: string) =>
    fake.room.report({ type: "left_out", id, text });
  return { ...fake, texts, leftOut };
}

describe("words that were left out", () => {
  it("lose their captions and stay to be asked", async () => {
    const { room, calls, texts, leftOut } = await inCall();
    room.caption("1", YOU, "Hôm nay ngày mấy");
    room.caption("2", AGENT_IDENTITY, "Ngày hai.");
    room.caption("3", YOU, "và bây giờ là");
    room.caption("4", YOU, "dự báo thời tiết", false);
    leftOut("l1", TV);
    expect(texts()).toEqual(["Hôm nay ngày mấy", "Ngày hai."]);
    expect(calls.snapshot().leftOut).toEqual([{ id: "l1", text: TV }]);
  });

  it("take only their unfinished caption with them when they are empty", async () => {
    const { room, calls, texts, leftOut } = await inCall();
    room.caption("1", YOU, "Bạn nói lại đi");
    room.caption("2", YOU, "ừ", false);
    leftOut("", "");
    expect(texts()).toEqual(["Bạn nói lại đi"]);
    expect(calls.snapshot().leftOut).toEqual([]);
  });

  it("do not come back with the end of their caption, but new words do", async () => {
    const { room, texts, leftOut } = await inCall();
    room.caption("1", YOU, "dự báo", false);
    leftOut("l1", TV);
    room.caption("1", YOU, "dự báo thời tiết");
    expect(texts()).toEqual([]);
    // The service uses the name of the caption again.
    room.caption("1", YOU, "Mấy giờ rồi", false);
    expect(texts()).toEqual(["Mấy giờ rồi"]);
  });

  it("are gone after two minutes, and at most the two newest are kept", async () => {
    const { calls, leftOut } = await inCall();
    leftOut("l1", "một");
    leftOut("l2", "hai");
    leftOut("l3", "ba");
    expect(calls.snapshot().leftOut.map((item) => item.id)).toEqual([
      "l2",
      "l3",
    ]);
    await vi.advanceTimersByTimeAsync(119_000);
    expect(calls.snapshot().leftOut).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(calls.snapshot().leftOut).toEqual([]);
  });

  it("are asked all the same, and then stand as what the person said", async () => {
    const { calls, room, texts, leftOut } = await inCall();
    room.joined.ask.mockResolvedValue("ok");
    leftOut("l1", TV);
    await calls.askAnyway("l1");
    expect(room.joined.ask).toHaveBeenCalledWith(
      AGENT_IDENTITY,
      "meeting.ask_anyway",
      '{"id":"l1"}',
    );
    expect(texts()).toEqual([TV]);
    expect(calls.snapshot().leftOut).toEqual([]);
  });

  it("say once that it is too late, when the service no longer has them", async () => {
    const { calls, room, texts, leftOut } = await inCall();
    room.joined.ask.mockResolvedValue("gone");
    leftOut("l1", TV);
    await calls.askAnyway("l1");
    expect(calls.snapshot().leftOut).toEqual([
      { id: "l1", text: TV, gone: true },
    ]);
    expect(texts()).toEqual([]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(calls.snapshot().leftOut).toEqual([]);
  });

  it("stay to be asked when the question does not get through", async () => {
    const { calls, room, leftOut } = await inCall();
    room.joined.ask.mockRejectedValue(new Error("no route"));
    leftOut("l1", TV);
    await calls.askAnyway("l1");
    expect(calls.snapshot().leftOut).toHaveLength(1);
  });
});
