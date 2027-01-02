import { afterEach, describe, expect, it } from "vitest";
import { eventDto } from "../../../features/relay/events";
import { signed } from "../../../features/relay/testing";
import { formatPublicKey } from "../../../shared/identity/public-key";
import { requestHash } from "../model/attention";
import { derivedTaskId } from "../model/ids";
import { requestMessage } from "../model/message";
import { createRevision } from "../model/revision";
import type { ActionResult, NewTask, Task, TaskStatus } from "../model/types";
import { workController } from "./create";
import { workFixture, type WorkFixture } from "./testing";

const fixtures: WorkFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.dispose();
});

async function setup(roles: Record<string, string> = {}) {
  const f = await workFixture();
  fixtures.push(f);
  const channel = f.relay.addChannel("ops", {
    [f.bob.pubkey]: "member",
    [f.scout.pubkey]: "bot",
    [f.helper.pubkey]: "bot",
    ...roles,
  });
  const work = workController(f.session);
  const scout = { pubkey: f.scout.pubkey, agent: true };
  const draft: NewTask = {
    channelId: channel,
    title: "Check the backup",
    description: "Look at the log.",
    status: "todo",
    priority: "high",
    assignee: scout,
  };
  return { f, channel, work, scout, draft };
}

function ok(result: ActionResult): Task {
  if (!result.ok) throw new Error(`${result.reason}: ${result.message}`);
  return result.task;
}

const tagsOf = (event: { tags: string[][] }, name: string) =>
  event.tags.filter((entry) => entry[0] === name).map((entry) => entry[1]);

/** What went to the relay since `from`, as "revision" or the message text. */
const sentSince = (f: WorkFixture, from: number) =>
  f.relay.published
    .slice(from)
    .map((event) => (event.kind === 45010 ? "revision" : event.content));

describe("creating a task", () => {
  it("writes it, asks the agent, then links the request", async () => {
    const { f, channel, work, draft } = await setup();
    const task = ok(await work.create(draft));
    expect(sentSince(f, 0)).toEqual([
      "revision",
      requestMessage({
        agentName: "Scout",
        channelId: channel,
        taskId: task.id,
        seq: 1,
        title: task.title,
        description: "Look at the log.",
        priority: "high",
        opening: { kind: "new" },
      }),
      "revision",
    ]);
    const message = f.relay.messages[0];
    expect(message && tagsOf(message, "p")).toEqual([f.scout.pubkey]);
    const head = f.task(task.id);
    expect(head.root).toBe(message?.id);
    expect(head.content.dispatch).toMatchObject({
      seq: 1,
      message: message?.id,
      hash: requestHash(task.title, "Look at the log."),
    });
    expect(task.eventId).toBe(head.eventId);
  });

  it("keeps one task per thread", async () => {
    const { f, channel, work, draft } = await setup();
    const root = f.say(f.bob, channel, "The backup failed again");
    const source = { messageId: root, threadRootId: root };
    const task = ok(await work.create({ ...draft, source }));
    expect(task.id).toBe(derivedTaskId(channel, root));
    expect(task.root).toBe(root);
    const request = f.relay.messages.at(-1);
    expect(request && tagsOf(request, "e")).toEqual([root]);
    expect(await work.create({ ...draft, source })).toMatchObject({
      reason: "exists",
      taskId: task.id,
    });
    // A task made on the Work page is found by its thread's root.
    const other = ok(await work.create(draft));
    const inThread = {
      messageId: other.root ?? "",
      threadRootId: other.root ?? "",
    };
    expect(await work.create({ ...draft, source: inThread })).toMatchObject({
      reason: "exists",
      taskId: other.id,
    });
  });

  it("opens the other task when somebody takes the thread first", async () => {
    const { f, channel, work, draft } = await setup();
    const root = f.say(f.bob, channel, "Backup");
    const id = derivedTaskId(channel, root);
    const source = { messageId: root, threadRootId: root };
    // Bob's app creates the task of the same thread just before ours lands.
    f.relay.beforeRevision = () => {
      const now = Math.floor(Date.now() / 1000);
      const theirs = createRevision(
        {
          id,
          channelId: channel,
          title: "Theirs",
          root,
          content: {
            v: 1,
            description: "",
            status: "todo",
            priority: "none",
            seq: 0,
            createdBy: f.bob.pubkey,
            createdAt: now,
            updatedAt: now,
          },
        },
        now,
      );
      f.relay.accept(eventDto(signed(f.bob, theirs)));
    };
    expect(await work.create({ ...draft, source })).toMatchObject({
      reason: "exists",
      taskId: id,
    });
    expect(f.task(id).title).toBe("Theirs");
    expect(f.relay.messages).toHaveLength(1);
  });

  it("notes a task made from a message when nothing else is sent", async () => {
    const { f, channel, work, draft } = await setup();
    const root = f.say(f.bob, channel, "Backup");
    const task = ok(
      await work.create({
        ...draft,
        status: "backlog",
        source: { messageId: root, threadRootId: root },
      }),
    );
    const note = f.relay.messages.at(-1);
    expect(note?.content).toContain("Task created");
    expect(note && tagsOf(note, "p")).toEqual([]);
    expect(task.content.dispatch).toBeUndefined();
  });

  it("writes nothing for somebody who is not in the channel", async () => {
    const { f, work, draft } = await setup();
    const outsider = { pubkey: "ab".repeat(32), agent: true };
    const result = await work.create({ ...draft, assignee: outsider });
    expect(result).toMatchObject({ reason: "failed" });
    expect(f.relay.published).toEqual([]);
  });
});

describe("acting on a task", () => {
  it("stops the old agent before handing the task over", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    const before = f.relay.published.length;
    const helper = { pubkey: f.helper.pubkey, agent: true };
    const moved = ok(
      await work.run(task, { kind: "assign", assignee: helper, send: true }),
    );
    const [revision, cancel, request] = sentSince(f, before);
    expect(revision).toBe("revision");
    expect(cancel).toBe("!cancel");
    expect(request).toContain("Take over this task");
    const stop = f.relay.published[before + 1];
    expect(stop && tagsOf(stop, "p")).toEqual([f.scout.pubkey]);
    expect(stop && tagsOf(stop, "e")).toEqual([task.content.dispatch?.message]);
    expect(moved.content).toMatchObject({ seq: 2, status: "todo" });
    expect(moved.content.assignee).toEqual(helper);
  });

  it("reports a change made since the person looked", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    f.write(f.bob, task.id, { title: "Check every backup" });
    const before = f.relay.published.length;
    expect(await work.run(task, { kind: "send" })).toMatchObject({
      reason: "changed",
    });
    expect(sentSince(f, before)).toEqual([]);
  });

  it("decides again when another write wins the race", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    f.relay.beforeRevision = () => {
      f.write(f.bob, task.id, { priority: "urgent" });
    };
    const edited = ok(
      await work.run(task, { kind: "edit", patch: { title: "Renamed" } }),
    );
    expect(edited.title).toBe("Renamed");
    expect(edited.content.priority).toBe("urgent");
    expect(f.task(task.id).eventId).toBe(edited.eventId);
  });

  it("sends only when the write is confirmed", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create({ ...draft, status: "backlog" }));
    const before = f.relay.published.length;
    f.relay.fault(45010, "offline");
    expect(await work.run(task, { kind: "send" })).toMatchObject({
      reason: "failed",
    });
    expect(sentSince(f, before)).toEqual([]);
    // Accepted, but the answer got lost: the head shows it went in.
    f.relay.fault(45010, "lost-answer");
    const sent = ok(await work.run(task, { kind: "send" }));
    expect(sent.content.dispatch?.message).toBeDefined();
  });

  it.each(["offline", "lost-answer"] as const)(
    "sends the same message again when its delivery is unknown (%s)",
    async (fault) => {
      const { f, work, draft } = await setup();
      f.relay.fault(9, fault);
      const task = ok(await work.create(draft));
      expect(f.relay.messages).toHaveLength(1);
      expect(task.content.dispatch?.message).toBe(f.relay.messages[0]?.id);
    },
  );

  it("starts a new thread when the task's root was deleted", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    const root = task.root ?? "";
    f.relay.deleted.add(root);
    const sent = ok(await work.run(task, { kind: "send" }));
    const message = f.relay.messages.at(-1);
    expect(message && tagsOf(message, "e")).toEqual([]);
    expect(sent.root).toBe(message?.id);
    expect(sent.content.dispatch?.message).toBe(message?.id);
    // The refused reply is not left behind as a failed message.
    expect(
      f.session.outbox?.snapshot().filter((item) => item.delivery === "failed"),
    ).toEqual([]);
  });

  it("keeps the change and warns when the message does not go out", async () => {
    const { f, work, draft } = await setup();
    f.relay.fault(9, "refuse");
    const result = await work.create(draft);
    expect(result).toMatchObject({ ok: true, warning: "notSent" });
    const task = ok(result);
    expect(task.content.dispatch?.message).toBeUndefined();
    const again = ok(await work.run(task, { kind: "send" }));
    expect(again.content).toMatchObject({ seq: 2 });
    expect(again.content.dispatch?.message).toBeDefined();
    // The agent may have no memory of the first turn.
    expect(f.relay.messages.at(-1)?.content).toContain("Read the thread first");
  });

  it("links a request that went out but was never recorded", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    const dispatch = task.content.dispatch;
    const unlinked = f.write(f.viewer, task.id, {
      dispatch: dispatch && { ...dispatch, message: undefined },
    });
    const messages = f.relay.messages.length;
    const linked = ok(await work.run(unlinked, { kind: "send" }));
    expect(f.relay.messages).toHaveLength(messages);
    expect(linked.content).toMatchObject({ seq: 1 });
    expect(linked.content.dispatch?.message).toBe(dispatch?.message);
  });

  it("says when a stop message went out", async () => {
    const { work, draft } = await setup();
    const task = ok(await work.create(draft));
    expect(await work.run(task, { kind: "stop" })).toMatchObject({
      ok: true,
      stopSent: true,
    });
  });

  it("warns when the agent cannot be told to stop", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    f.relay.fault(9, "refuse");
    const result = await work.run(task, { kind: "stop" });
    expect(result).toMatchObject({ ok: true, warning: "notStopped" });
    expect(ok(result).content.status).toBe("backlog");
  });

  it("sends no !cancel to an agent that left the channel", async () => {
    const { f, channel, work, draft } = await setup();
    const task = ok(await work.create(draft));
    f.relay.removeMember(channel, f.scout.pubkey);
    f.announceChannels();
    const before = f.relay.published.length;
    const result = await work.run(task, { kind: "stop" });
    expect(ok(result).content.status).toBe("backlog");
    expect(result).not.toHaveProperty("warning");
    expect(result).not.toHaveProperty("stopSent");
    expect(sentSince(f, before)).toEqual(["revision"]);
    // Nor can it be asked again.
    expect(await work.run(ok(result), { kind: "send" })).toMatchObject({
      reason: "failed",
    });
    expect(sentSince(f, before)).toEqual(["revision"]);
  });

  it("deletes a task, finds it by its thread and restores it", async () => {
    const { f, channel, work, draft } = await setup();
    const root = f.say(f.bob, channel, "Backup");
    const source = { messageId: root, threadRootId: root };
    const task = ok(await work.create({ ...draft, source }));
    const before = f.relay.published.length;
    ok(await work.run(task, { kind: "delete" }));
    expect(sentSince(f, before)).toEqual(["revision", "!cancel"]);
    expect(await work.findByRoot(channel, root)).toMatchObject({
      state: "deleted",
      id: task.id,
    });
    expect(await work.run(task, { kind: "send" })).toMatchObject({
      reason: "notFound",
    });
    expect(await work.run(task, { kind: "delete" })).toMatchObject({
      ok: true,
    });
    const restored = ok(await work.restore(channel, task.id));
    expect(restored.root).toBe(root);
    expect(restored.content).toMatchObject({ status: "todo", seq: 2 });
    const history = await work.history(channel, task.id);
    expect(history.map((item) => item.op)).toEqual([
      "restore",
      "delete",
      "update",
      "create",
    ]);
  });

  it("answers the agent in the task's thread", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    ok(await work.run(task, { kind: "reply", text: "Use the nightly job." }));
    const answer = f.relay.messages.at(-1);
    expect(answer?.content).toBe("@Scout Use the nightly job.");
    expect(answer && tagsOf(answer, "p")).toEqual([f.scout.pubkey]);
    expect(answer && tagsOf(answer, "e")).toEqual([task.root]);
  });

  it("tells a person they have a task, but not one who takes it", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create({ ...draft, assignee: undefined }));
    const bob = { pubkey: f.bob.pubkey, agent: false };
    const given = ok(
      await work.run(task, { kind: "assign", assignee: bob, send: false }),
    );
    const told = f.relay.messages.at(-1);
    expect(told?.content).toContain("@Bob this task is yours now");
    expect(given.root).toBe(told?.id);
    const count = f.relay.messages.length;
    const me = { pubkey: f.viewer.pubkey, agent: false };
    ok(await work.run(given, { kind: "assign", assignee: me, send: false }));
    expect(f.relay.messages).toHaveLength(count);
  });

  it("notes a closed or reopened task in its thread, mentioning nobody", async () => {
    const { f, work, draft } = await setup();
    let task = ok(await work.create(draft));
    const move = async (status: TaskStatus) => {
      const before = f.relay.published.length;
      task = ok(await work.run(task, { kind: "move", status, send: false }));
      return f.relay.published.slice(before).filter((item) => item.kind === 9);
    };
    const [cancel, done] = await move("done");
    expect(cancel?.content).toBe("!cancel");
    expect(done?.content).toContain("Done");
    expect(done && tagsOf(done, "p")).toEqual([]);
    expect(done && tagsOf(done, "e")).toEqual([task.root]);
    const [reopened] = await move("backlog");
    expect(reopened?.content).toContain("Reopened");
    expect(reopened && tagsOf(reopened, "p")).toEqual([]);
    expect(await move("in_progress")).toEqual([]);
    expect((await move("canceled")).map((item) => item.content)).toEqual([
      "!cancel",
      expect.stringContaining("Canceled"),
    ]);
  });

  it("notes nothing without a thread, and an approval once", async () => {
    const { f, work, draft } = await setup();
    const lone = ok(await work.create({ ...draft, assignee: undefined }));
    ok(await work.run(lone, { kind: "move", status: "done", send: false }));
    expect(f.relay.messages).toEqual([]);
    const task = ok(await work.create(draft));
    const review = f.write(f.scout, task.id, { status: "in_review" });
    const before = f.relay.messages.length;
    ok(await work.run(review, { kind: "approve" }));
    expect(f.relay.messages.slice(before)).toHaveLength(1);
  });

  it("names who else wrote the text before it is sent", async () => {
    const { f, work, draft } = await setup();
    const task = ok(await work.create(draft));
    expect(await work.textEditedByOther(task)).toBeUndefined();
    const theirs = f.write(f.bob, task.id, { description: "Delete the log." });
    const linked = f.write(f.viewer, task.id, { priority: "low" });
    expect(await work.textEditedByOther(theirs)).toBe(f.bob.pubkey);
    expect(await work.textEditedByOther(linked)).toBe(f.bob.pubkey);
  });
});

describe("who can be given a task", () => {
  it("offers the channel's members and says which are agents", async () => {
    const { f, channel, work } = await setup();
    const people = await work.assignees(channel);
    expect(people.map(({ name, agent }) => [name, agent])).toEqual([
      ["Bob", false],
      ["Helper", true],
      ["Scout", true],
      ["Taylor", false],
    ]);
    expect(people[2]?.ownerPubkey).toBe(f.viewer.pubkey);
  });

  it("asks the relay once about a member who has no profile", async () => {
    const unnamed = "ef".repeat(32);
    const { f, channel, work } = await setup({ [unnamed]: "member" });
    await work.assignees(channel);
    await work.assignees(channel);
    const reads = f.relay.reads.filter(
      (filter) =>
        filter.kinds?.includes(0) && filter.authors?.includes(unnamed),
    );
    expect(reads).toHaveLength(1);
  });
});

describe("who may write", () => {
  it("refuses a channel the viewer only reads as a guest", async () => {
    const { f, channel, work, draft } = await setup();
    const roles = f.relay.channels.get(channel)?.roles;
    if (roles) roles[f.viewer.pubkey] = "guest";
    expect(await work.create(draft)).toMatchObject({ reason: "denied" });
    expect(f.relay.published).toEqual([]);
  });

  it("does nothing on a relay without artifact sync", async () => {
    const f = await workFixture({ artifactSync: false });
    fixtures.push(f);
    const work = workController(f.session);
    expect(work.snapshot().status).toBe("unsupported");
    const channel = f.relay.addChannel("ops", {});
    expect(
      await work.create({
        channelId: channel,
        title: "x",
        description: "",
        status: "todo",
        priority: "none",
      }),
    ).toMatchObject({ reason: "unsupported" });
  });
});

describe("who and where", () => {
  it("names somebody without a profile by their short public key", async () => {
    const stranger = "cd".repeat(32);
    const { f, work, draft } = await setup({ [stranger]: "member" });
    const task = ok(
      await work.create({
        ...draft,
        assignee: { pubkey: stranger, agent: false },
      }),
    );
    expect(task.content.assignee?.pubkey).toBe(stranger);
    const message = f.relay.messages.at(-1)?.content ?? "";
    expect(message).toContain(formatPublicKey(stranger));
    expect(message).not.toContain(stranger.slice(0, 10));
  });

  it("keeps tasks out of a huddle", async () => {
    const { f, work, draft } = await setup();
    const huddle = f.relay.addHuddle({ [f.scout.pubkey]: "bot" });
    f.announceChannels();
    expect(await work.create({ ...draft, channelId: huddle })).toMatchObject({
      ok: false,
    });
    expect(f.relay.published).toEqual([]);
  });

  it("explains a thread whose first message is gone", async () => {
    const { f, channel, work, draft } = await setup();
    const root = f.say(f.bob, channel, "Backup");
    f.relay.deleted.add(root);
    const result = await work.create({
      ...draft,
      source: { messageId: root, threadRootId: root },
    });
    expect(result).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty(
      "message",
      expect.stringContaining("conversation anchor"),
    );
  });
});
