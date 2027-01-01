import { describe, expect, it } from "vitest";
import {
  creation,
  decide,
  restoredContent,
  unlinkedRequest,
  type WriteAction,
} from "./actions";
import { requestHash } from "./attention";
import type { Task, TaskContent, TaskStatus } from "./types";

const ME = "11".repeat(32);
const BOB = "22".repeat(32);
const SCOUT = "33".repeat(32);
const OTHER_AGENT = "44".repeat(32);
const NOW = 2_000_000_000;

const agent = { pubkey: SCOUT, agent: true } as const;
const person = { pubkey: BOB, agent: false } as const;
const actor = { viewer: ME, now: NOW };

function task(content: Partial<TaskContent> = {}): Task {
  return {
    id: "0a1b2c3d-0000-4000-8000-000000000009",
    channelId: "0a1b2c3d-0000-4000-8000-000000000001",
    eventId: "ee".repeat(32),
    title: "Check the backup",
    updatedBy: ME,
    content: {
      v: 1,
      description: "Look at the log.",
      status: "todo",
      priority: "none",
      seq: 3,
      createdBy: ME,
      createdAt: 1,
      updatedAt: 1,
      ...content,
    },
    extraContent: {},
    extraTags: [],
    readOnly: false,
  };
}

const sent = (status: TaskStatus, extra: Partial<TaskContent> = {}) => {
  const base = task({ assignee: agent, status, seq: 3, ...extra });
  const dispatch = {
    seq: 3,
    by: ME,
    at: 10,
    message: "aa".repeat(32),
    hash: requestHash(base.title, base.content.description),
  };
  return task({ ...base.content, dispatch });
};

function run(head: Task, action: WriteAction, base: Task = head) {
  return decide(base, head, action, actor);
}

function written(head: Task, action: WriteAction, base: Task = head) {
  const result = run(head, action, base);
  if (result.kind !== "write") throw new Error(`Not written: ${result.kind}`);
  return result;
}

describe("sending and stopping", () => {
  it.each(["backlog", "todo", "in_progress", "blocked", "in_review"] as const)(
    "sends an agent's %s task as a new decision in todo",
    (status) => {
      const result = written(sent(status), { kind: "send" });
      expect(result.content).toMatchObject({ status: "todo", seq: 4 });
      expect(result.content.dispatch).toMatchObject({ seq: 4, by: ME });
      expect(result.content.dispatch?.message).toBeUndefined();
      expect(result.effects.request).toEqual({ kind: "again" });
    },
  );

  it("opens as new or changed, and refuses ended work and people", () => {
    const fresh = written(task({ assignee: agent }), { kind: "send" });
    expect(fresh.effects.request).toEqual({ kind: "new" });
    const edited = { ...sent("todo"), title: "Check all backups" };
    expect(written(edited, { kind: "send" }).effects.request).toEqual({
      kind: "changed",
    });
    expect(run(sent("done"), { kind: "send" }).kind).toBe("refused");
    const theirs = task({ assignee: person });
    expect(run(theirs, { kind: "send" }).kind).toBe("refused");
  });

  it("parks a stopped task and cancels the agent's turn", () => {
    const result = written(sent("in_progress", { startedAt: 5 }), {
      kind: "stop",
    });
    expect(result.content).toMatchObject({ status: "backlog", seq: 4 });
    expect(result.content.startedAt).toBeUndefined();
    expect(result.effects).toEqual({ cancel: SCOUT });
    expect(run(sent("in_review"), { kind: "stop" }).kind).toBe("unchanged");
  });
});

describe("assigning", () => {
  const assign = (
    head: Task,
    assignee: typeof agent | typeof person | undefined,
    send = true,
  ) => written(head, { kind: "assign", assignee, send });

  it("sends a waiting task to its new agent and stops the old one", () => {
    const next = { pubkey: OTHER_AGENT, agent: true };
    const result = written(sent("in_progress"), {
      kind: "assign",
      assignee: next,
      send: true,
    });
    expect(result.content).toMatchObject({
      assignee: next,
      status: "todo",
      seq: 4,
    });
    expect(result.effects).toEqual({
      cancel: SCOUT,
      request: { kind: "takeover" },
    });
  });

  it("asks nothing of a new agent for a parked task", () => {
    const result = assign(task({ status: "backlog" }), agent);
    expect(result.content).toMatchObject({ status: "backlog", seq: 4 });
    expect(result.content.dispatch).toBeUndefined();
    expect(result.effects.request).toBeUndefined();
  });

  it("keeps ended work ended unless it is sent", () => {
    const done = task({ status: "done" });
    expect(assign(done, agent, false).content.status).toBe("done");
    expect(assign(done, agent, true).content.status).toBe("todo");
  });

  it("does not count unsent work as started by the new agent", () => {
    const result = assign(task({ status: "in_progress" }), agent, false);
    expect(result.content.status).toBe("todo");
    expect(result.effects.request).toBeUndefined();
  });

  it.each(["in_progress", "blocked"] as const)(
    "returns an agent's %s task given to a person to todo",
    (status) => {
      const head = sent(status, { blockedBy: "agent" });
      const result = assign(head, person);
      expect(result.content).toMatchObject({
        status: "todo",
        seq: 4,
        assignee: person,
      });
      expect(result.content.blockedBy).toBeUndefined();
      expect(result.effects).toEqual({
        cancel: SCOUT,
        tell: { kind: "assigned", pubkey: BOB, previous: SCOUT },
      });
    },
  );

  it("keeps status and seq between people, and stays silent on a claim", () => {
    const head = task({ assignee: person, status: "in_progress" });
    const mine = { pubkey: ME, agent: false };
    const claimed = written(head, {
      kind: "assign",
      assignee: mine,
      send: false,
    });
    expect(claimed.content).toMatchObject({ status: "in_progress", seq: 3 });
    expect(claimed.effects.tell).toBeUndefined();
    const dropped = assign(head, undefined);
    expect(dropped.content.assignee).toBeUndefined();
    expect(dropped.effects.tell).toBeUndefined();
  });

  it("writes nothing for the same assignee", () => {
    const action = { kind: "assign", assignee: agent, send: true } as const;
    expect(run(sent("done"), action).kind).toBe("unchanged");
  });

  it("stores only the key and whether it is an agent", () => {
    const rich = { pubkey: BOB, agent: false, name: "Bob" };
    const result = written(task(), {
      kind: "assign",
      assignee: rich,
      send: false,
    });
    expect(result.content.assignee).toEqual(person);
  });
});

describe("moving", () => {
  const move = (head: Task, status: TaskStatus, send = false) =>
    written(head, { kind: "move", status, send });

  it.each([
    ["done", { completedAt: NOW }, "done"],
    ["in_review", { finishedAt: NOW }, undefined],
    ["blocked", { blockedBy: "person" }, undefined],
    ["canceled", {}, "canceled"],
    ["backlog", {}, undefined],
  ] as const)("moves a waiting agent task to %s", (status, times, moved) => {
    const result = move(sent("todo"), status);
    expect(result.content).toMatchObject({ status, seq: 4, ...times });
    expect(result.effects).toEqual({ cancel: SCOUT, moved });
  });

  it("notes a task that is closed or reopened, and no other move", () => {
    const noted = (from: TaskStatus, to: TaskStatus, send = false) =>
      move(sent(from), to, send).effects.moved;
    expect(noted("in_review", "done")).toBe("done");
    expect(noted("done", "canceled")).toBe("canceled");
    expect(noted("done", "backlog")).toBe("reopened");
    expect(noted("canceled", "todo")).toBe("reopened");
    // The request that goes out says it in the thread already.
    expect(noted("done", "todo", true)).toBeUndefined();
    expect(noted("todo", "in_progress")).toBeUndefined();
  });

  it("only changes the column, keeping an answered turn valid", () => {
    const head = sent("blocked", { blockedBy: "agent" });
    const result = move(head, "in_progress");
    expect(result.content).toMatchObject({
      status: "in_progress",
      seq: 3,
      startedAt: NOW,
    });
    expect(result.content.blockedBy).toBeUndefined();
    expect(result.effects).toEqual({});
  });

  it("closes old requests when ended work is reopened by hand", () => {
    const head = sent("done", { startedAt: 1, finishedAt: 2, completedAt: 3 });
    const result = move(head, "todo");
    expect(result.content).toMatchObject({ status: "todo", seq: 4 });
    expect(result.content.startedAt).toBeUndefined();
    expect(result.content.finishedAt).toBeUndefined();
    expect(result.content.completedAt).toBeUndefined();
  });

  it("sends along when asked, and not for a person", () => {
    const result = move(sent("in_review"), "in_progress", true);
    expect(result.content).toMatchObject({ status: "todo", seq: 4 });
    expect(result.effects.request).toEqual({ kind: "again" });
    const theirs = task({ assignee: person, status: "backlog" });
    expect(move(theirs, "todo", true).effects).toEqual({});
  });

  it("writes nothing for the same column", () => {
    const action = { kind: "move", status: "todo", send: true } as const;
    expect(run(sent("todo"), action).kind).toBe("unchanged");
  });
});

describe("review", () => {
  it("approves a task in review and leaves a note", () => {
    const result = written(sent("in_review"), { kind: "approve" });
    expect(result.content).toMatchObject({ status: "done", seq: 4 });
    expect(result.effects).toEqual({ approved: true });
    expect(run(sent("todo"), { kind: "approve" }).kind).toBe("refused");
  });

  it("sends changes to the agent or tells the person", () => {
    const action = { kind: "requestChanges", comment: " Add size. " } as const;
    const toAgent = written(sent("in_review"), action);
    expect(toAgent.content.status).toBe("todo");
    expect(toAgent.effects.request).toEqual({
      kind: "changes",
      comment: "Add size.",
    });
    const toPerson = written(
      task({ assignee: person, status: "in_review" }),
      action,
    );
    expect(toPerson.effects.tell).toEqual({
      kind: "changes",
      pubkey: BOB,
      comment: "Add size.",
    });
  });

  it("needs a comment and someone to read it", () => {
    const empty = { kind: "requestChanges", comment: "  " } as const;
    expect(run(sent("in_review"), empty).kind).toBe("refused");
    const nobody = task({ status: "in_review" });
    const action = { kind: "requestChanges", comment: "x" } as const;
    expect(run(nobody, action).kind).toBe("refused");
  });
});

describe("editing", () => {
  it("merges field by field and keeps other people's changes", () => {
    const base = task();
    const head = task({ priority: "high" });
    const result = written(
      head,
      { kind: "edit", patch: { title: "Check backups", due: "2027-01-05" } },
      base,
    );
    expect(result.title).toBe("Check backups");
    expect(result.content).toMatchObject({
      priority: "high",
      due: "2027-01-05",
      seq: 3,
      status: "todo",
    });
    expect(result.effects).toEqual({});
  });

  it("reports a field both changed, and writes nothing new", () => {
    const base = task();
    const head = task({ description: "Theirs" });
    const mine = { kind: "edit", patch: { description: "Mine" } } as const;
    expect(run(head, mine, base)).toMatchObject({ reason: "changed" });
    const same = { kind: "edit", patch: { description: "Theirs" } } as const;
    expect(run(head, same, base).kind).toBe("unchanged");
    const untouched = {
      kind: "edit",
      patch: { description: base.content.description },
    } as const;
    expect(run(head, untouched, base).kind).toBe("unchanged");
  });

  it("clears a due date with null", () => {
    const head = task({ due: "2027-01-05" });
    const result = written(head, { kind: "edit", patch: { due: null } });
    expect(result.content.due).toBeUndefined();
  });

  it.each([
    { title: "" },
    { title: "Two\nlines" },
    { title: "a".repeat(201) },
    { title: `${"é".repeat(200)}é` },
    { description: "a".repeat(8001) },
    { due: "2027-02-30" },
    { due: "soon" },
  ])("refuses the input %j", (patch) => {
    expect(run(task(), { kind: "edit", patch })).toMatchObject({
      reason: "failed",
    });
  });

  it("counts a title in bytes as well as characters", () => {
    const patch = { title: "é".repeat(200) };
    expect(run(task(), { kind: "edit", patch }).kind).toBe("write");
    const wide = { title: "漢".repeat(171) };
    expect(run(task(), { kind: "edit", patch: wide }).kind).toBe("refused");
  });
});

describe("what an action was decided on", () => {
  const base = sent("in_review");
  const differences = {
    seq: sent("in_review", { seq: 9 }),
    status: sent("done"),
    title: { ...base, title: "Renamed" },
    description: sent("in_review", { description: "Other" }),
    assignee: sent("in_review", {
      assignee: { pubkey: OTHER_AGENT, agent: true },
    }),
  };
  const actions: Record<string, [WriteAction, string[]]> = {
    send: [
      { kind: "send" },
      ["seq", "status", "title", "description", "assignee"],
    ],
    requestChanges: [
      { kind: "requestChanges", comment: "x" },
      ["seq", "status", "title", "description", "assignee"],
    ],
    stop: [{ kind: "stop" }, ["assignee"]],
    "assign without sending": [
      { kind: "assign", assignee: person, send: false },
      ["assignee"],
    ],
    "assign and send": [
      { kind: "assign", assignee: person, send: true },
      ["assignee", "title", "description"],
    ],
    "move without sending": [
      { kind: "move", status: "canceled", send: false },
      ["status", "assignee"],
    ],
    "move and send": [
      { kind: "move", status: "todo", send: true },
      ["status", "assignee", "title", "description"],
    ],
    approve: [{ kind: "approve" }, ["status", "seq"]],
    delete: [{ kind: "delete" }, []],
  };

  it.each(Object.entries(actions))(
    "reports changed for %s only where it matters",
    (_name, [action, fields]) => {
      for (const [field, head] of Object.entries(differences)) {
        const result = run(head, action, base);
        const changed =
          result.kind === "refused" && result.reason === "changed";
        expect([field, changed]).toEqual([field, fields.includes(field)]);
      }
    },
  );

  it("sees a start that would now need asking before assigning", () => {
    const head = sent("done");
    const action = { kind: "assign", assignee: person, send: true } as const;
    expect(run(head, action, sent("in_progress"))).toMatchObject({
      reason: "changed",
    });
  });

  it("never writes a task it cannot read", () => {
    const head = { ...task(), readOnly: true };
    expect(run(head, { kind: "delete" })).toMatchObject({
      reason: "unsupported",
    });
  });

  it("cancels a waiting agent when its task is deleted", () => {
    expect(run(sent("todo"), { kind: "delete" })).toEqual({
      kind: "delete",
      effects: { cancel: SCOUT },
    });
    expect(run(sent("done"), { kind: "delete" })).toEqual({
      kind: "delete",
      effects: { cancel: undefined },
    });
  });
});

describe("creating and restoring", () => {
  const input = {
    channelId: "0a1b2c3d-0000-4000-8000-000000000001",
    title: "  New  ",
    description: "",
    status: "todo",
    priority: "low",
  } as const;

  it("asks an agent at once only when the task starts in todo", () => {
    const now = creation({ ...input, assignee: agent }, actor);
    expect(now).toMatchObject({
      title: "New",
      content: { seq: 1, dispatch: { seq: 1, by: ME } },
      effects: { request: { kind: "new" } },
    });
    const parked = creation(
      { ...input, status: "backlog", assignee: agent },
      actor,
    );
    expect(parked).toMatchObject({ content: { seq: 0 }, effects: {} });
  });

  it("tells a person, but not the viewer", () => {
    const theirs = creation({ ...input, assignee: person }, actor);
    expect(theirs).toMatchObject({
      effects: { tell: { kind: "assigned", pubkey: BOB } },
    });
    const mine = { pubkey: ME, agent: false };
    expect(creation({ ...input, assignee: mine }, actor)).toMatchObject({
      effects: {},
    });
  });

  it("remembers the message it was made from", () => {
    const source = {
      messageId: "bb".repeat(32),
      threadRootId: "cc".repeat(32),
    };
    const result = creation({ ...input, source }, actor);
    expect(result).toMatchObject({ content: { source: source.messageId } });
  });

  it("refuses a bad title or date", () => {
    expect(creation({ ...input, title: " " }, actor).kind).toBe("refused");
    expect(creation({ ...input, due: "2027-13-01" }, actor).kind).toBe(
      "refused",
    );
  });

  it("restores interrupted agent work to todo as a new decision", () => {
    const content = restoredContent(
      sent("blocked", { blockedBy: "agent", startedAt: 4 }),
      actor,
    );
    expect(content).toMatchObject({ status: "todo", seq: 4, updatedAt: NOW });
    expect(content.blockedBy).toBeUndefined();
    expect(content.startedAt).toBeUndefined();
    const ended = restoredContent(sent("done"), actor);
    expect(ended.status).toBe("done");
  });
});

describe("an unlinked request", () => {
  it("is the current one of an agent's todo task with no message", () => {
    const linked = sent("todo");
    const dispatch = { ...linked.content.dispatch, message: undefined };
    const unlinked = task({ ...linked.content, dispatch: dispatch as never });
    expect(unlinkedRequest(unlinked)).toMatchObject({ seq: 3 });
    expect(unlinkedRequest(linked)).toBeUndefined();
    expect(unlinkedRequest({ ...unlinked, title: "Changed" })).toBeUndefined();
    expect(
      unlinkedRequest(task({ ...unlinked.content, seq: 4 })),
    ).toBeUndefined();
  });
});
