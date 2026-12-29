/** Window and system commands, and the desktop services a browser has no
 * counterpart for. */
import { text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import { iconData, renderQr } from "./qr";

function openUrl(value: string): void {
  const url = new URL(value);
  if (!["https:", "http:", "mailto:"].includes(url.protocol))
    throw new Error("This link can't be opened");
  window.open(url.href, "_blank", "noopener,noreferrer");
}

/** As the desktop answers when its build names no sign-in server. */
const signInCommands: Commands = {
  federated_identity_snapshot: () => ({
    status: "unconfigured",
    authority: null,
    revision: "",
    email: null,
    failure: null,
    expiresAt: null,
    expiring: false,
    cleanup: false,
  }),
  federated_identity_servers: () => [],
  federated_identity_requires: () => false,
  federated_identity_ask_again: () => null,
  federated_identity_cancel_sign_in: () => null,
};

export const platformCommands: Commands = {
  ...signInCommands,
  qr_code: async (args) => {
    const variant = text(args, "variant") === "dark" ? "dark" : "light";
    return renderQr(text(args, "value"), variant, await iconData());
  },
  "plugin:opener|open_url": (args) => openUrl(text(args, "url")),
  "plugin:window|show": () => null,
  // Relay staff tools need the admin API's Rust client, so none is advertised
  // and the app hides them.
  relay_admin_discover: () => null,
  // No old Buzz installation to import from.
  legacy_communities: () => [],
};
