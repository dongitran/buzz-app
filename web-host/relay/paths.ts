/** Which relay requests this host sends. Mirrors `request_url`, `signed_http`
 * and `cancellable_read` in src-tauri/src/relay.rs. */
import {
  activityReadPath,
  followsReadPath,
} from "../../browser-host/activity-api.mjs";

export type Method = "GET" | "POST";

const WRITES = new Set([
  "/query",
  "/buzz/v1/me/read-state",
  "/events",
  "/api/invites",
  "/api/invites/revoke",
  "/api/invites/claim",
  "/api/invites/accept-policy",
  "/gifs/search",
  "/profiles/search",
]);
const INVITE_LIST =
  /^\/api\/invites(\?before=\d{1,20}_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/;
const CANCELLABLE_WRITES = new Set([
  "/query",
  "/profiles/search",
  "/gifs/search",
]);

function ownRead(path: string): boolean {
  const query = path.indexOf("?");
  if (query < 0) return false;
  const search = path.slice(query);
  return activityReadPath(search) === path || followsReadPath(search) === path;
}

export function allowedRequest(method: string, path: string): boolean {
  if (method === "POST") return WRITES.has(path);
  if (method !== "GET") return false;
  return (
    path === "/" ||
    path === "/api/join-policy" ||
    INVITE_LIST.test(path) ||
    ownRead(path)
  );
}

/** Every write, the owner's invite list and the viewer's own read state. */
export function signedRequest(method: string, path: string): boolean {
  return method === "POST" || INVITE_LIST.test(path) || ownRead(path);
}

export function cancellableRead(method: string, path: string): boolean {
  return method === "POST" ? CANCELLABLE_WRITES.has(path) : ownRead(path);
}
