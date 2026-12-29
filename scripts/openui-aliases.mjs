import { fileURLToPath } from "node:url";

/** Keeps the OpenUI inspector, which is fetched from a CDN, out of the app. */
export const openUIAliases = [
  {
    find: /^@openuidev\/devtools$/,
    replacement: fileURLToPath(
      new URL("../src/bundled/openui/no-devtools.ts", import.meta.url),
    ),
  },
];
