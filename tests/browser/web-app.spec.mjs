// The web build as a person uses it: the built page, `web-host/` and a relay,
// with no desktop host and no development broker.
import { chromium } from "@playwright/test";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  gripTipKey,
  sidebarTourKey,
} from "../../src/bundled/channels/seen-keys.ts";
import { expect, stopRoutes, test as base } from "./playwright-test.mjs";
import { build, preview } from "./vite-server.mjs";
import { hasLiveKit, serveCalls, startLiveKit } from "./web-call.mjs";
import { createWebRelay } from "./web-relay.mjs";

const RELAY = "https://relay.example.org";
const configFile = fileURLToPath(
  new URL("../../vite.web.config.ts", import.meta.url),
);

const test = base.extend({
  site: [
    async ({ browserName: _browser }, use) => {
      const outDir = await mkdtemp(join(tmpdir(), "buzz-web-build-"));
      const config = { configFile, logLevel: "error", build: { outDir } };
      await build(config);
      const server = await preview({
        ...config,
        preview: { host: "127.0.0.1", port: 0 },
      });
      await use(`http://127.0.0.1:${server.httpServer.address().port}/`);
      await server.close();
      await rm(outDir, { recursive: true, force: true });
    },
    { scope: "worker", timeout: 120_000 },
  ],
  // Made up for this run; no journey ever handles a real person's key.
  secret: async ({ browserName: _browser }, use) => {
    await use(generateSecretKey());
  },
  relay: async ({ context, secret }, use) => {
    await use(await serveRelay(context, secret));
  },
});

async function serveRelay(context, secret) {
  // The sidebar tour and grip tip open over conversations, so these journeys
  // start as someone who has seen them.
  await context.addInitScript(
    ({ viewer, keys }) => {
      for (const key of keys)
        localStorage.setItem(`buzz.seen.v1:${viewer}:${key}`, "1");
    },
    { viewer: getPublicKey(secret), keys: [sidebarTourKey, gripTipKey] },
  );
  const relay = createWebRelay(RELAY, secret);
  await relay.serve(context);
  return relay;
}

async function signIn(page, site, secret) {
  await page.goto(site);
  await page.getByRole("button", { name: "I’ve used Buzz before" }).click();
  await page.getByRole("button", { name: /Use my private key/ }).click();
  await page.getByLabel("Private key (nsec)").fill(nip19.nsecEncode(secret));
  await page.getByRole("button", { name: "Continue with this key" }).click();
}

async function joinCommunity(page) {
  await page
    .getByRole("textbox", { name: /Community (address|URL)|community URL/ })
    .fill(RELAY);
  await page.getByRole("button", { name: /^(Join|Continue)$/ }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Actions for general" }).waitFor();
}

async function openSettings(page, section) {
  await page.getByRole("button", { name: "Your profile" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("button", { name: section, exact: true }).click();
}

/** Every key record the web host holds on this device. */
const storedKeys = (page) =>
  page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("buzz-web-identity");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    if (!db.objectStoreNames.contains("keys")) return 0;
    const count = await new Promise((resolve) => {
      const read = db.transaction("keys").objectStore("keys").count();
      read.onsuccess = () => resolve(read.result);
    });
    db.close();
    return count;
  });

const CALL = "0a1b2c3d-0000-4000-8000-00000000ca11";
const seconds = () => Math.floor(Date.now() / 1000);

/** Opens the channel, with an agent in it that has written the card of a call. */
async function startCall({ page, site, secret, relay }) {
  await signIn(page, site, secret);
  await joinCommunity(page);
  await page
    .getByRole("button", { name: /^general/ })
    .first()
    .click();
  const bee = relay.agent("Bee");
  const started = seconds() - 120;
  const payload = {
    call: CALL,
    agent: bee.pubkey,
    state: "live",
    started,
    expires: started + 420,
    people: [{ pubkey: getPublicKey(secret), from: started }],
  };
  const card = bee.post("voice-call", payload, "Call with Bee, going on");
  return { bee, card, payload };
}

test.describe("Cards and boards of calls", () => {
  test("User can see who is in a call and, later, that it has ended", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const { bee, card, payload } = await startCall({
      page,
      site,
      secret,
      relay,
    });
    const live = page.getByRole("article", {
      name: /^Call with Bee, going on since .*, with Web Tester\.$/,
    });
    await expect(live).toBeVisible();
    await expect(
      live.getByRole("button", { name: "Open board" }),
    ).toBeVisible();

    bee.edit(
      card,
      "voice-call",
      { ...payload, state: "ended", ended: payload.started + 120 },
      "Call with Bee, ended",
    );
    await expect(
      page.getByRole("article", {
        name: "Call with Bee ended after 2 minutes, with Web Tester.",
      }),
    ).toBeVisible();
    await expect(live).toHaveCount(0);
  });

  test("User can see what an earlier call was about", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const { bee, card, payload } = await startCall({
      page,
      site,
      secret,
      relay,
    });
    const transcript = bee.post(
      "voice-transcript",
      { call: CALL, agent: bee.pubkey, part: 1 },
      "**Web Tester** 14:03 · Draw the sign-in page",
      card,
    );
    bee.edit(
      card,
      "voice-call",
      {
        ...payload,
        state: "ended",
        ended: payload.started + 720,
        turns: 2,
        topic: "The sign-in page",
        recap: "A session lasts 30 days.",
        open: ["Sign in with a code as well?"],
        transcript,
      },
      "Call with Bee, ended",
    );
    const earlier = page.getByRole("article", {
      name: /^Call with Bee ended after 12 minutes, with Web Tester\. About: The sign-in page$/,
    });
    await expect(earlier.getByText("The sign-in page")).toBeVisible();
    await expect(earlier.getByText("A session lasts 30 days.")).toBeVisible();
    await expect(earlier.getByRole("list", { name: "Still open" })).toHaveText(
      "Sign in with a code as well?",
    );
    await earlier.getByRole("button", { name: "Transcript" }).click();
    await expect(page.getByText("Draw the sign-in page")).toBeVisible();
  });

  test("User can open the board of a call and see the diagram change", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const { bee, card } = await startCall({ page, site, secret, relay });
    const drawing = {
      call: CALL,
      agent: bee.pubkey,
      rev: 1,
      kind: "mermaid",
      title: "How to sign in",
      content: "flowchart LR\n  A[Open the page] --> B[Sign in]",
      shown: true,
    };
    const message = bee.post("voice-board", drawing, "How to sign in", card);
    await page.getByRole("button", { name: "Open board" }).click();
    const board = page.getByRole("region", { name: "Board" });
    const picture = board.getByRole("img", { name: "How to sign in" });
    await expect(picture).toContainText("Open the page");

    bee.edit(
      message,
      "voice-board",
      {
        ...drawing,
        rev: 2,
        content: `${drawing.content}\n  B --> C[Welcome]`,
      },
      "How to sign in",
    );
    await expect(picture).toContainText("Welcome");
    await expect(picture).toContainText("Open the page");
  });
});

/** Journeys in a call. They bring a browser of their own, with a stand-in for
 * the microphone, and talk to a LiveKit on this machine. */
const calling = test.extend({
  liveKit: [
    async ({ browserName: _browser }, use) => {
      const server = await startLiveKit();
      await use(server);
      server.stop();
    },
    { scope: "worker" },
  ],
  caller: async ({ site, secret, liveKit }, use) => {
    const browser = await chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    });
    // The page's policy allows no address without TLS, as the LiveKit here is.
    const context = await browser.newContext({
      bypassCSP: true,
      permissions: ["microphone"],
      viewport: { width: 1440, height: 950 },
      locale: "en-US",
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const relay = await serveRelay(context, secret);
    const page = await context.newPage();
    // How many bytes the page has recorded, before the library is loaded.
    await page.addInitScript(() => {
      window.recorded = 0;
      window.MediaRecorder = class extends MediaRecorder {
        constructor(...given) {
          super(...given);
          this.addEventListener("dataavailable", ({ data }) => {
            window.recorded += data.size;
          });
        }
      };
    });
    /** Signs in, opens the channel and presses `Call Bee`. */
    const call = async ({ held = false } = {}) => {
      const bee = relay.agent("Bee");
      const service = await serveCalls(browser, context, {
        url: liveKit.url,
        relay: RELAY,
        channel: relay.channel,
        pubkey: bee.pubkey,
        viewer: getPublicKey(secret),
        held,
      });
      await signIn(page, site, secret);
      await joinCommunity(page);
      await page
        .getByRole("button", { name: /^general/ })
        .first()
        .click();
      await page
        .getByRole("button", { name: "Call an agent", exact: true })
        .click();
      await page.getByRole("button", { name: "Call Bee" }).click();
      const panel = page.getByRole("region", { name: "Call with Bee" });
      const status = panel.getByRole("status").first();
      const recorded = () => page.evaluate(() => window.recorded);
      return { ...service, panel, recorded, status };
    };
    await use(call);
    await stopRoutes(context);
    await browser.close();
  },
});

calling.describe("A call", () => {
  calling.skip(
    ({ browserName }) => browserName !== "chromium",
    "Chromium brings a stand-in microphone, and Linux WebKit cannot record",
  );
  calling.skip(
    () => !process.env.CI && !hasLiveKit(),
    "needs livekit-server on the PATH",
  );

  calling(
    "User can speak while the call still connects",
    async ({ caller }) => {
      const { agent, answer, recorded, status } = await caller({ held: true });
      await expect(status).toHaveText("Go ahead and talk, connecting…");
      await expect.poll(recorded).toBeGreaterThan(8_000);
      answer();
      await expect(status).toHaveText("Bee is listening");
      // Taken in as it went in: the page has had no reason to send it again.
      expect(await agent.published()).toBe(1);
      // What was said in the meantime has reached the agent.
      await expect.poll(agent.early).toBeGreaterThan(8_000);
    },
  );

  calling("User can see that the microphone is off", async ({ caller }) => {
    const { agent, panel, status } = await caller();
    await expect(status).toHaveText("Bee is listening");
    await panel.getByRole("button", { name: "Mute", exact: true }).click();
    await expect(status).toHaveText("You're muted");
    await expect.poll(agent.microphoneMuted).toBe(true);
    await panel.getByRole("button", { name: "Unmute" }).click();
    await expect(status).toHaveText("Bee is listening");
  });

  calling("User can ask with words that were left out", async ({ caller }) => {
    const { agent, panel, status } = await caller();
    await expect(status).toHaveText("Bee is listening");
    const text = "Is the shop open today?";
    await agent.send({ type: "left_out", id: "l1", text });
    const words = panel.getByText(text);
    await expect(words).toBeVisible();
    const ask = panel.getByRole("button", { name: "Ask Bee this" });
    await ask.click();
    await expect.poll(agent.asked).toEqual(["l1"]);
    await expect(ask).toHaveCount(0);
    // They stand with what was said, as anything that was asked.
    await expect(words).toBeVisible();
  });
});

test.describe("The web app", () => {
  test("User can sign in with their key, join a community and send a message", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    await signIn(page, site, secret);
    await joinCommunity(page);
    await page
      .getByRole("button", { name: /^general/ })
      .first()
      .click();
    await page.getByRole("textbox", { name: /Message/ }).fill("Hello, web");
    await page.getByRole("button", { name: "Send message" }).click();

    await expect(page.getByText("Hello, web").first()).toBeVisible();
    await expect.poll(() => relay.messages().length).toBe(1);
    expect(relay.messages()[0].pubkey).toBe(getPublicKey(secret));
    expect(await page.evaluate(() => [...window.__buzzWebUnhandled])).toEqual(
      [],
    );
    // The key is kept sealed; nothing readable holds it.
    const readable = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(readable).not.toContain(nip19.nsecEncode(secret));
  });

  test("User can see a card in a tab whose build the server has replaced", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    relay.post(
      '```openui-lang\nroot = Card([TextContent("Release checklist")])\n```',
    );
    await signIn(page, site, secret);
    // Until the page loads again, the server has another build, and no longer
    // the file of this one that draws cards.
    let replaced = true;
    let missed = 0;
    await page.route("**/assets/OpenUIBlock-*.js", (route) => {
      if (!replaced) return route.fallback();
      missed += 1;
      return route.fulfill({ status: 404 });
    });
    await page.route(site, async (route) => {
      if (route.request().resourceType() === "document") {
        replaced = false;
        return route.fallback();
      }
      const html = await (await route.fetch()).text();
      return route.fulfill({
        contentType: "text/html",
        body: html.replaceAll("/assets/", "/assets/newer-"),
      });
    });
    // The channel opens as the community is joined.
    await joinCommunity(page);

    // Only the drawn card has this text on its own; the source has more.
    await expect(
      page.getByText("Release checklist", { exact: true }),
    ).toBeVisible();
    expect(missed).toBeGreaterThan(0);
    expect(replaced).toBe(false);
  });

  test("User can sign in and find the communities their directory lists", async ({
    page,
    site,
    secret,
    relay: _relay,
  }) => {
    const signed = [];
    await page.route(`${site}__buzz-communities`, (route) => {
      signed.push(route.request().headers().authorization);
      return route.fulfill({ json: { communities: [RELAY] } });
    });
    await signIn(page, site, secret);

    await expect(
      page.getByRole("button", { name: "Actions for general" }),
    ).toBeVisible();
    expect(signed[0]).toMatch(/^Nostr /);
  });

  test("User can start without a key, save the new one and join", async ({
    page,
    site,
    relay,
  }) => {
    await page.goto(site);
    await page.getByRole("button", { name: "I’m new to Buzz" }).click();
    await page
      .getByRole("textbox", { name: /Community (address|URL)|community URL/ })
      .fill(RELAY);
    await page.getByRole("button", { name: /^(Join|Continue)$/ }).click();
    await page.getByRole("button", { name: "Create my key" }).click();

    const onward = page.getByRole("button", { name: "Continue", exact: true });
    await expect(onward).toBeDisabled();
    await page.getByRole("button", { name: "Reveal private key" }).click();
    const shown = page.getByRole("textbox", { name: "Private key (nsec)" });
    await expect(shown).toHaveValue(/^nsec1[02-9ac-hj-np-z]{58}$/);
    const key = await shown.inputValue();
    await page.getByRole("checkbox", { name: "I have my key" }).check();
    await onward.click();
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page
      .getByRole("textbox", { name: /name/i })
      .first()
      .fill("New Person");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(
      page.getByRole("button", { name: "Your profile" }),
    ).toBeVisible();
    await expect.poll(() => relay.newcomers()).toContain("New Person");
    expect(await storedKeys(page)).toBe(1);
    const readable = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(readable).not.toContain(key);
    await expect(page.locator("body")).not.toContainText(key);
  });

  test("User can download a file again after downloading it", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    relay.postFile();
    await signIn(page, site, secret);
    await joinCommunity(page);
    await page
      .getByRole("button", { name: /^general/ })
      .first()
      .click();
    const card = page.getByRole("button", { name: /notes\.txt$/ }).first();
    for (let turn = 0; turn < 2; turn++) {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        card.click(),
      ]);
      expect(download.suggestedFilename()).toBe("notes.txt");
      expect(await readFile(await download.path(), "utf8")).toBe(
        "quarterly notes",
      );
    }
    // The browser says nothing about where the file went, so nothing to open.
    await expect(card).toHaveAccessibleName("Download notes.txt");
    await expect(page.getByText(/Couldn’t/)).toHaveCount(0);
  });

  test("User can't send their private key anywhere as a community address", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const key = nip19.nsecEncode(secret);
    const asked = [];
    page.on("request", (request) => asked.push(request.url()));
    await signIn(page, site, secret);
    const address = page.getByRole("textbox", {
      name: /Community (address|URL)|community URL/,
    });
    await address.fill(key);

    await expect(
      page.getByText("That’s your private key, not a community address."),
    ).toBeVisible();
    await expect(address).toHaveValue("");
    await expect(
      page.getByRole("button", { name: /^(Join|Continue)$/ }),
    ).toBeDisabled();
    await expect(page.locator("body")).not.toContainText(key);
    expect(asked.filter((url) => url.includes(key.slice(0, 20)))).toEqual([]);
    expect(relay.requested).toEqual([]);
  });

  test("User can sign out and leave no key on the device", async ({
    page,
    context,
    site,
    secret,
    relay: _relay,
  }) => {
    await context.grantPermissions([]);
    await signIn(page, site, secret);
    await joinCommunity(page);
    await openSettings(page, "Identity");
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("button", { name: "Remove from device" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByRole("button", { name: "Reveal private key" }).click();
    await dialog.getByRole("checkbox", { name: "I have my key" }).check();
    await dialog
      .getByRole("checkbox", { name: /Also erase everything/ })
      .check();
    await dialog.getByRole("textbox").last().fill("erase all my data");
    await dialog.getByRole("button", { name: "Remove and erase data" }).click();

    await expect(
      page.getByRole("button", { name: "I’ve used Buzz before" }),
    ).toBeVisible();
    expect(page.url()).toBe(site);
    expect(await storedKeys(page)).toBe(0);
  });
});

// A deployment without a service of calls answers these with the page itself.
const CALL_PLACES = "**/__buzz-voice/v1/places";
const CALL_JOIN = "**/__buzz-voice/v1/join";

test.describe("Calls with an agent", () => {
  async function openGeneral(page, site, secret) {
    await signIn(page, site, secret);
    await joinCommunity(page);
    await page
      .getByRole("button", { name: /^general/ })
      .first()
      .click();
  }

  test("User can work as before where no calls are offered", async ({
    page,
    site,
    secret,
    relay: _relay,
  }) => {
    await page.route(CALL_PLACES, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Buzz</title>",
      }),
    );
    const asked = page.waitForResponse(CALL_PLACES);
    await openGeneral(page, site, secret);
    await asked;

    await expect(page.getByRole("textbox", { name: /Message/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Call / })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  /** Offers these agents in #general, and refuses every call. */
  async function offer(page, channel, agents) {
    // Not every browser of these journeys has a microphone; a silent track
    // stands in for one, and no call comes about.
    await page.addInitScript(() => {
      MediaDevices.prototype.getUserMedia = async () =>
        new AudioContext().createMediaStreamDestination().stream;
    });
    const places = agents.map((agent) => ({ relay: RELAY, channel, agent }));
    await page.route(CALL_PLACES, (route) =>
      route.fulfill({ json: { places, minutes_left: 60 } }),
    );
    await page.route(CALL_JOIN, (route) =>
      route.fulfill({ status: 403, json: { error: "not_allowed" } }),
    );
  }

  /** Picks an agent in the list, and gives what `join` was then asked. */
  async function pick(page, opener, name) {
    await page.getByRole("button", { name: opener }).click();
    const asked = page.waitForRequest(CALL_JOIN);
    await page
      .getByRole("dialog", { name: "Call an agent" })
      .getByRole("button", { name: `Call ${name}` })
      .click();
    return (await asked).postDataJSON();
  }

  const BEE = { pubkey: "1".repeat(64), name: "Bee" };

  test("User can read why they may not call an agent", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    await offer(page, relay.channel, [BEE]);
    await openGeneral(page, site, secret);

    await pick(page, "Call an agent", "Bee");

    const call = page.getByRole("region", { name: "Call with Bee" });
    await expect(call.getByRole("alert")).toContainText(
      "not allowed to call Bee",
    );
    await expect(
      call.getByRole("button", { name: "Call again" }),
    ).toBeVisible();
    await expect(call.getByRole("button", { name: "Leave" })).toHaveCount(0);
  });

  test("User can choose which agent of a channel to call", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const dot = relay.agent("Dot", { owner: secret });
    const agents = [BEE, { pubkey: dot.pubkey, name: "Dot" }];
    await offer(page, relay.channel, agents);
    await openGeneral(page, site, secret);

    await page.getByRole("button", { name: "Call an agent" }).click();
    const list = page.getByRole("dialog", { name: "Call an agent" });
    await expect(
      list
        .getByRole("group", { name: "Your agents" })
        .getByRole("button", { name: "Call Dot" }),
    ).toBeVisible();
    await expect(
      list
        .getByRole("group", { name: "Other agents" })
        .getByRole("button", { name: "Call Bee" }),
    ).toBeVisible();
    const asked = page.waitForRequest(CALL_JOIN);
    await list.getByRole("button", { name: "Call Dot" }).click();

    expect((await asked).postDataJSON()).toEqual({
      relay: RELAY,
      channel: relay.channel,
      agent: dot.pubkey,
    });
    await expect(
      page.getByRole("region", { name: "Call with Dot" }),
    ).toBeVisible();
    await expect(list).toBeHidden();
  });

  test("User can call another agent after a call", async ({
    page,
    site,
    secret,
    relay,
  }) => {
    const dot = { pubkey: "2".repeat(64), name: "Dot" };
    await offer(page, relay.channel, [BEE, dot]);
    await openGeneral(page, site, secret);
    const first = await pick(page, "Call an agent", "Bee");
    expect(first.agent).toBe(BEE.pubkey);

    const second = await pick(page, "Call another agent", "Dot");

    expect(second.agent).toBe(dot.pubkey);
    await expect(
      page.getByRole("region", { name: "Call with Dot" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Call with Bee" }),
    ).toHaveCount(0);
  });
});
