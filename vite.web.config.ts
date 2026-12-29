/** The web app: the desktop frontend over `web-host/`, which stands in for the
 * native host. Run `pnpm web:dev`; `pnpm web:build` writes `dist-web/`. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import baseConfig from "./vite.config.ts";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const WORKER = "/buzz-sw.js";

const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' https: wss:",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "frame-src 'self' https://block.github.io/buzz/embed/",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

/** Points `index.html` at the web entry, and in a build adds the policy that
 * keeps third-party code away from the key this page holds. */
function webPage(build: boolean): Plugin {
  return {
    name: "buzz-web-page",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => ({
        html: html.replace('src="/src/main.tsx"', 'src="/web-host/main.ts"'),
        tags: build
          ? [
              {
                tag: "meta",
                attrs: {
                  "http-equiv": "Content-Security-Policy",
                  content: POLICY,
                },
                injectTo: "head-prepend",
              },
            ]
          : [],
      }),
    },
  };
}

/** The media worker keeps a fixed address at the root, its scope. */
function mediaWorker(): Plugin {
  const source = () => readFileSync(file("web-host/media/sw.js"), "utf8");
  return {
    name: "buzz-web-media-worker",
    configureServer(server) {
      server.middlewares.use(WORKER, (_request, response) => {
        response.setHeader("content-type", "text/javascript");
        response.setHeader("cache-control", "no-cache");
        response.end(source());
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: WORKER.slice(1),
        source: source(),
      });
    },
  };
}

/** `browser-host` record modules also run here: give them the three Node
 * modules and the `Buffer` they use. Nothing else sees these stand-ins. */
function recordModules(): Plugin {
  const shims = new Map([
    ["node:crypto", file("web-host/shims/crypto.ts")],
    ["node:util", file("web-host/shims/util.ts")],
    ["node:timers/promises", file("web-host/shims/timers.ts")],
  ]);
  const buffer = JSON.stringify(file("web-host/shims/buffer.ts"));
  const directory = file("browser-host/");
  return {
    name: "buzz-web-record-modules",
    enforce: "pre",
    resolveId(source, importer) {
      if (importer?.startsWith(directory)) return shims.get(source);
      return undefined;
    },
    transform(code, id) {
      if (!id.startsWith(directory) || !code.includes("Buffer.")) return;
      return { code: `import { Buffer } from ${buffer};\n${code}`, map: null };
    },
  };
}

export default defineConfig(async (env) => {
  // No development broker and no Builderlab sign-in: the key stays in the tab.
  process.env.BUZZ_DEV_VIEWER = "";
  process.env.BUZZ_BUILD_FEDERATED_IDENTITY_CONFIG = "";
  const base = await baseConfig(env);
  const web = mergeConfig(base, {
    plugins: [recordModules(), mediaWorker(), webPage(env.command === "build")],
    define: { "import.meta.env.VITE_BUZZ_WEB": '"1"' },
    build: { outDir: "dist-web" },
  });
  // Only the app itself: huddle, compute and the secret form are desktop windows.
  web.build.rollupOptions.input = { main: file("index.html") };
  return web;
});
