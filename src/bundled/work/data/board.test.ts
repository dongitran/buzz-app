import { afterEach, describe, expect, it, vi } from "vitest";
import { attention } from "../model/attention";
import type { ActionResult, Task } from "../model/types";
import { workController } from "./create";
import { workFixture, type WorkFixture } from "./testing";

const fixtures: WorkFixture[] = [];
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  for (const fixture of fixtures.splice(0)) fixture.dispose();
});

async function setup() {
  const f = await workFixture();
  fixtures.push(f);
  const members = { [f.bob.pubkey]: "member", [f.scout.pubkey]: "bot" };
  const channel = f.relay.addChannel("ops", members);
  const work = workController(f.session);
  const add = async (title: string, channelId = channel): Promise<Task> => {
    const result: ActionResult = await work.create({
      channelId,
      title,
      description: "",
      status: "todo",
      priority: "none",
      assignee: { pubkey: f.scout.pubkey, agent: true },
    });
    if (!result.ok) throw new Error(result.message);
    return result.task;
  };
  const watchBoard = () => stops.push(work.subscribe(() => {}));
  const ready = () =>
    vi.waitFor(() => expect(work.snapshot().status).toBe("ready"));
  const titles = () =>
    work
      .snapshot()
      .tasks.map((task) => task.title)
      .sort();
  return { f, channel, work, members, add, watchBoard, ready, titles };
}

describe("the board", () => {
  it("shows the tasks of joined stream channels and follows them", async () => {
    const h = await setup();
    const dm = h.f.relay.addChannel("dm", h.members, "dm");
    const forum = h.f.relay.addChannel("forum", h.members, "forum");
    h.watchBoard();
    await h.ready();
    expect(h.work.snapshot().channels.map((item) => item.id)).toEqual([
      h.channel,
    ]);
    const task = await h.add("First");
    await vi.waitFor(() => expect(h.titles()).toEqual(["First"]));
    h.f.write(h.f.scout, task.id, { status: "in_review" });
    await vi.waitFor(() =>
      expect(h.work.snapshot().tasks[0]?.content.status).toBe("in_review"),
    );
    for (const sink of h.f.relay.sinks)
      expect(sink.filter["#h"]).not.toContain(dm);
    expect(h.work.snapshot().channels.map((item) => item.id)).not.toContain(
      forum,
    );
  });

  it("leaves out a channel the viewer may not read", async () => {
    const h = await setup();
    const hidden = h.f.relay.addChannel("hidden", h.members);
    const roles = h.f.relay.channels.get(hidden)?.roles;
    if (roles) roles[h.f.viewer.pubkey] = "writer";
    await h.add("Visible");
    h.watchBoard();
    await h.ready();
    await vi.waitFor(() => expect(h.titles()).toEqual(["Visible"]));
    expect(h.work.snapshot().channels.map((item) => item.name)).toEqual([
      "ops",
    ]);
    expect(h.f.relay.sinks.size).toBe(1);
  });

  it("keeps only open tasks when a view is too large", async () => {
    const h = await setup();
    const done = await h.add("Old");
    await h.add("New");
    h.f.write(h.f.viewer, done.id, { status: "done" });
    h.f.relay.maxSync = 1;
    h.watchBoard();
    await vi.waitFor(() => expect(h.titles()).toEqual(["New"]));
    expect(h.work.snapshot()).toMatchObject({
      status: "ready",
      closedOmitted: true,
    });
    // A single task the views leave out is read by itself.
    const watch = h.work.watch(h.channel, done.id);
    stops.push(watch.subscribe(() => {}));
    await vi.waitFor(() =>
      expect(watch.snapshot()).toMatchObject({
        state: "live",
        task: { title: "Old" },
      }),
    );
  });

  it("renews its channel list only when a channel's members change", async () => {
    const h = await setup();
    await h.add("One");
    const changed = vi.fn();
    stops.push(h.work.subscribe(changed));
    await vi.waitFor(() => expect(h.titles()).toEqual(["One"]));
    const { channels } = h.work.snapshot();
    await h.add("Two");
    await vi.waitFor(() => expect(h.titles()).toEqual(["One", "Two"]));
    expect(h.work.snapshot().channels).toBe(channels);
    changed.mockClear();
    // Who can be given a task is read again when the list is a new one.
    h.f.relay.removeMember(h.channel, h.f.scout.pubkey);
    h.f.announceChannels();
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    expect(h.work.snapshot().channels).not.toBe(channels);
    expect(h.work.snapshot().channels[0]?.members).not.toContain(
      h.f.scout.pubkey,
    );
  });

  it("follows a channel joined while it is shown", async () => {
    const h = await setup();
    h.watchBoard();
    await h.ready();
    const later = h.f.relay.addChannel("later", h.members);
    h.f.announceChannels();
    await vi.waitFor(() =>
      expect(h.work.snapshot().channels.map((item) => item.id)).toContain(
        later,
      ),
    );
    await h.add("There", later);
    await vi.waitFor(() => expect(h.titles()).toEqual(["There"]));
  });

  it("stays ready while a joined channel's view loads", async () => {
    const h = await setup();
    await h.add("Here");
    const seen: string[] = [];
    stops.push(h.work.subscribe(() => seen.push(h.work.snapshot().status)));
    await h.ready();
    seen.length = 0;
    const later = h.f.relay.addChannel("later", h.members);
    h.f.announceChannels();
    await h.add("There", later);
    await vi.waitFor(() => expect(h.titles()).toEqual(["Here", "There"]));
    expect(seen).not.toContain("loading");
  });

  it("leaves huddles out", async () => {
    const h = await setup();
    const huddle = h.f.relay.addHuddle(h.members);
    h.f.announceChannels();
    h.watchBoard();
    await h.ready();
    const ids = h.work.snapshot().channels.map((channel) => channel.id);
    expect(ids).toContain(h.channel);
    expect(ids).not.toContain(huddle);
  });

  it("says so when the session has no room for another view, and tries again", async () => {
    const h = await setup();
    // Other features share the session's 32 views.
    const others = Array.from({ length: 32 }, () =>
      h.f.session.artifacts.sync({
        artifact: "current",
        "#h": [crypto.randomUUID()],
      }),
    );
    h.watchBoard();
    await vi.waitFor(() =>
      expect(h.work.snapshot()).toMatchObject({
        status: "error",
        error: expect.stringContaining("Too many live lists"),
      }),
    );
    others[0]?.dispose();
    h.work.retry();
    await h.ready();
  });

  it("ends every view when the last listener leaves", async () => {
    const h = await setup();
    const task = await h.add("One");
    const stopBoard = h.work.subscribe(() => {});
    const chip = h.work.threadTask(h.channel, task.root ?? "");
    const stopChip = chip.subscribe(() => {});
    await h.ready();
    // The board's view and the chip's.
    expect(h.f.relay.sinks.size).toBe(2);
    stopBoard();
    await vi.waitFor(() => expect(h.f.relay.sinks.size).toBe(1));
    stopChip();
    await vi.waitFor(() => expect(h.f.relay.sinks.size).toBe(0));
  });
});

describe("watching one task", () => {
  it("serves it from the board's views, then as deleted", async () => {
    const h = await setup();
    const task = await h.add("Watched");
    h.watchBoard();
    const watch = h.work.watch(h.channel, task.id);
    const seen = vi.fn();
    stops.push(watch.subscribe(seen));
    await vi.waitFor(() =>
      expect(watch.snapshot()).toMatchObject({ state: "live" }),
    );
    expect(h.f.relay.sinks.size).toBe(1);
    await h.work.run(task, { kind: "delete" });
    await vi.waitFor(() =>
      expect(watch.snapshot()).toMatchObject({ state: "deleted" }),
    );
    expect(seen).toHaveBeenCalled();
  });

  it("says when there is no such task", async () => {
    const h = await setup();
    const watch = h.work.watch(h.channel, crypto.randomUUID());
    stops.push(watch.subscribe(() => {}));
    await vi.waitFor(() =>
      expect(watch.snapshot()).toEqual({ state: "missing" }),
    );
  });

  it("reads a link card's task once, without opening a view", async () => {
    const h = await setup();
    const task = await h.add("Linked");
    const watch = h.work.watch(h.channel, task.id);
    stops.push(watch.subscribe(() => {}));
    await vi.waitFor(() =>
      expect(watch.snapshot()).toMatchObject({
        state: "live",
        task: { title: "Linked" },
      }),
    );
    expect(h.f.relay.sinks.size).toBe(0);
  });

  it("says when it couldn't be read, and reads again on retry", async () => {
    const h = await setup();
    const task = await h.add("Flaky");
    h.f.relay.readsFail = true;
    const watch = h.work.watch(h.channel, task.id);
    stops.push(watch.subscribe(() => {}));
    await vi.waitFor(() =>
      expect(watch.snapshot()).toEqual({ state: "failed" }),
    );
    h.f.relay.readsFail = false;
    watch.retry();
    await vi.waitFor(() =>
      expect(watch.snapshot()).toMatchObject({ state: "live" }),
    );
  });
});

describe("a chat's task chips", () => {
  it("follow the thread's task from its own channel alone", async () => {
    const h = await setup();
    const other = h.f.relay.addChannel("dev", h.members);
    const task = await h.add("Here");
    await h.add("Elsewhere", other);
    const chip = h.work.threadTask(h.channel, task.root ?? "");
    stops.push(chip.subscribe(() => {}));
    await vi.waitFor(() => expect(chip.snapshot()?.title).toBe("Here"));
    expect([...h.f.relay.sinks].map(({ filter }) => filter["#h"])).toEqual([
      [h.channel],
    ]);
    h.f.write(h.f.scout, task.id, { status: "in_review" });
    await vi.waitFor(() =>
      expect(chip.snapshot()?.content.status).toBe("in_review"),
    );
  });
});

describe("thread activity", () => {
  type Harness = Awaited<ReturnType<typeof setup>>;

  /** A task the agent blocked a minute ago, and who says what in its thread. */
  async function blocked(h: Harness, title: string) {
    const task = await h.add(title);
    const now = Math.floor(Date.now() / 1000);
    const { dispatch } = task.content;
    h.f.write(h.f.scout, task.id, {
      status: "blocked",
      blockedBy: "agent",
      updatedAt: now - 60,
      ...(dispatch && { dispatch: { ...dispatch, at: now - 100 } }),
    });
    const root = task.root ?? "";
    const ask = (text: string, later: number) =>
      h.f.say(h.f.scout, h.channel, text, { root, later });
    const answer = (text: string, later: number) =>
      h.f.say(h.f.bob, h.channel, text, {
        root,
        later,
        mentions: [h.f.scout.pubkey],
      });
    return { id: task.id, now, root, ask, answer };
  }

  const warnings = (h: Harness) => {
    const { tasks, activity } = h.work.snapshot();
    const now = Math.floor(Date.now() / 1000);
    return Object.fromEntries(
      tasks.map((task) => [
        task.title,
        attention(task, now, activity.get(task.id)),
      ]),
    );
  };

  it("hints when the agent writes after an answer and stays blocked", async () => {
    const h = await setup();
    const waiting = await blocked(h, "Waiting");
    const stayed = await blocked(h, "Stayed");
    const again = await blocked(h, "Asked again");
    for (const thread of [waiting, stayed, again]) {
      thread.ask("Which log?", -50);
      thread.answer("The nightly one", -40);
    }
    stayed.ask("Never mind then.", -30);
    // A second question: the earlier answer is not one to it.
    h.f.write(h.f.scout, again.id, { updatedAt: again.now - 20 });
    again.ask("And which day?", -10);
    h.watchBoard();
    await vi.waitFor(() =>
      expect(warnings(h)).toEqual({
        Waiting: undefined,
        Stayed: "repliedNotUpdated",
        "Asked again": undefined,
      }),
    );
  });

  it("reads the thread again as soon as a reply is sent", async () => {
    const h = await setup();
    const thread = await blocked(h, "Asked");
    thread.ask("Which log?", -50);
    h.f.say(h.f.bob, h.channel, "The nightly one", {
      root: thread.root,
      later: -40,
    });
    h.watchBoard();
    await vi.waitFor(() =>
      expect(warnings(h)).toEqual({ Asked: "replyNotDelivered" }),
    );
    const [task] = h.work.snapshot().tasks;
    if (!task) throw new Error("No task");
    await h.work.run(task, { kind: "reply", text: "Please read it." });
    await vi.waitFor(() => expect(warnings(h)).toEqual({ Asked: undefined }));
  });

  it("tells whether the agent got the answer to its question", async () => {
    const h = await setup();
    const answered = await h.add("Answered");
    const missed = await h.add("Missed");
    for (const task of [answered, missed]) {
      h.f.write(h.f.scout, task.id, {
        status: "blocked",
        blockedBy: "agent",
      });
      const root = task.root ?? "";
      h.f.say(h.f.scout, h.channel, "Which log?", { root, later: 1 });
      h.f.say(h.f.bob, h.channel, "The nightly one", {
        root,
        later: 2,
        mentions: task === answered ? [h.f.scout.pubkey] : [],
      });
    }
    h.watchBoard();
    await vi.waitFor(() =>
      expect(h.work.snapshot().activity.get(missed.id)).toMatchObject({
        unansweredAt: expect.any(Number),
        agentRepliedAt: expect.any(Number),
      }),
    );
    const { tasks, activity } = h.work.snapshot();
    const now = Math.floor(Date.now() / 1000);
    expect(
      Object.fromEntries(
        tasks.map((task) => [
          task.title,
          attention(task, now, activity.get(task.id)),
        ]),
      ),
    ).toEqual({ Answered: undefined, Missed: "replyNotDelivered" });
  });
});
