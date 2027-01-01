import type { PluginModule } from "../../plugins/api";
import { registerBoard } from "./board";
import { registerCall } from "./call";

export const inject = ["panels", "relay", "conversation"];
export const apply: PluginModule["apply"] = (ctx) => {
  registerBoard(ctx);
  registerCall(ctx);
};
