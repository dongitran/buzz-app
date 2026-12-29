/** The web app's entry: stands in for the native host, then starts the app. */
import { openVault, webCommands } from "./commands";
import { finishErase } from "./identity/wipe";
import { install } from "./ipc/install";
import { startMedia } from "./media/auth";

async function start(): Promise<void> {
  await finishErase();
  const vault = openVault();
  install(webCommands(vault));
  await startMedia(vault);
  await import("../src/main.tsx");
}

// `public/launch-init.js` shows "Buzz couldn’t open" for what stops startup.
start().catch((error: unknown) => {
  window.__buzzStartup?.failed(error);
});
