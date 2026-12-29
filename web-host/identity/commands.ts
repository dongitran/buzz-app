/** `identity_*`, `sign_out` and the backup commands the identity screens ask. */
import { field, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "./vault";
import { eraseOnNextStart } from "./wipe";

/** Tabs of this origin, so one sign-out ends them all. */
const SIGN_OUT = "buzz-web.sign-out";

export function followSignOut(reload: () => void): void {
  new BroadcastChannel(SIGN_OUT).onmessage = () => reload();
}

/** Builderlab's encrypted key backup needs the desktop uploader. */
const NO_RECOVERY = "Backup recovery is unavailable.";
const unavailable = () => {
  throw new Error(NO_RECOVERY);
};

const backupCommands = (vault: Vault): Commands => {
  const choice = async () => ({
    available: false,
    pubkey: await vault.viewer(),
    automatic: null,
  });
  return {
    nsec_backup_available: () => false,
    nsec_backup_choice: choice,
    nsec_backup_set_choice: choice,
    nsec_backup_confirmed: () => false,
    nsec_backup_watch: () => null,
    // As a desktop build without Builderlab reports it: the person keeps their
    // own key. Without this the identity card can't tell and shows "unknown".
    nsec_backup_state: async () => {
      const pubkey = await vault.viewer();
      return {
        seq: 1,
        pass: 0,
        builderlab: false,
        status: "idle",
        ...(pubkey && {
          management: {
            pubkey,
            policy: "self-managed",
            initialBackupConfirmed: false,
          },
        }),
      };
    },
    nsec_backup_retry: () => 0,
    nsec_backup_session: () => null,
    nsec_restore_begin: unavailable,
    nsec_restore_wait: unavailable,
    nsec_restore_install: unavailable,
    nsec_restore_cancel: () => null,
  };
};

/** As a desktop restart does, start from the app's first screen: the address
 * still names a page of the account that just left. */
const restart = () => location.replace(import.meta.env.BASE_URL);

export function identityCommands(
  vault: Vault,
  reload: () => void = restart,
): Commands {
  return {
    identity_restore: () => vault.viewer(),
    identity_create: () => vault.create(),
    identity_import: (args) => vault.import(text(args, "nsec")),
    identity_import_legacy: () => null,
    identity_legacy_available: () => false,
    identity_export: () => vault.export(),
    sign_out_wipe_refusal: () => null,
    sign_out: async (args) => {
      const wipe = field(args, "wipe") === true;
      await vault.remove();
      if (wipe) eraseOnNextStart();
      new BroadcastChannel(SIGN_OUT).postMessage("signed-out");
      // After the command has answered, as a desktop restart does.
      setTimeout(reload, 0);
    },
    ...backupCommands(vault),
  };
}
