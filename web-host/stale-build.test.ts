// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchForStaleBuild } from "./stale-build";

const entry = (name: string) =>
  `<script type="module" crossorigin src="/assets/${name}.js"></script>`;
const answer =
  (html: string, ok = true) =>
  () =>
    Promise.resolve({ ok, text: () => Promise.resolve(html) });
const reload = vi.fn();
let server: () => Promise<unknown>;
let stop: () => void;

/** A part of the app that loads late did not arrive. */
const fail = () => {
  window.dispatchEvent(new Event("vite:preloadError"));
  return new Promise((resolve) => setTimeout(resolve));
};

beforeEach(() => {
  sessionStorage.clear();
  document.head.innerHTML = entry("main-old");
  vi.stubGlobal("fetch", () => server());
  stop = watchForStaleBuild(reload);
});
afterEach(() => {
  stop();
  reload.mockReset();
  vi.unstubAllGlobals();
});

it("reloads once when a part is missing and the server has another build", async () => {
  server = answer(entry("main-new"));
  await fail();
  await fail();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("keeps the page when the server has its build, fails or can't be reached", async () => {
  server = answer(entry("main-old"));
  await fail();
  server = answer("<h1>Bad gateway</h1>", false);
  await fail();
  server = () => Promise.reject(new TypeError("Failed to fetch"));
  await fail();
  expect(reload).not.toHaveBeenCalled();
});
