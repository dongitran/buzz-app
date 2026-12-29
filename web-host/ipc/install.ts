/** Puts this host where `@tauri-apps/api` looks for the native side. */
import { register, unregister } from "./callbacks";
import { mediaPath } from "../media/url";
import type { Commands, InvokeOptions } from "./types";

/** Commands the app asked for that the web host does not have. Journey tests
 * read this to find gaps. */
const unhandled = new Set<string>();

export async function dispatch(
  commands: Commands,
  command: string,
  args: unknown,
  options: InvokeOptions = {},
): Promise<unknown> {
  const handler = Object.hasOwn(commands, command)
    ? commands[command]
    : undefined;
  // Native commands reject with a string; callers test for one.
  if (!handler) {
    unhandled.add(command);
    return Promise.reject(`${command} is not available in the web app`);
  }
  try {
    return await handler(args, options);
  } catch (error) {
    return Promise.reject(error instanceof Error ? error.message : error);
  }
}

export function install(commands: Commands, target: object = window): void {
  const window_ = { label: "main" };
  Object.assign(target, {
    __TAURI_INTERNALS__: {
      invoke: (command: string, args: unknown = {}, options?: InvokeOptions) =>
        dispatch(commands, command, args, options),
      transformCallback: register,
      unregisterCallback: unregister,
      convertFileSrc: mediaPath,
      metadata: {
        currentWindow: window_,
        currentWebview: { ...window_, windowLabel: "main" },
      },
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
    __buzzWebUnhandled: unhandled,
  });
}
