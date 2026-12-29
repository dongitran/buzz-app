/** Repository and workflow reads. */
import { finalizeEvent } from "nostr-tools";
import { communityGitRepository } from "../../src/features/repos/git";
import { workflowRunsPath } from "../../src/features/workflows/http";
import { field, text } from "../ipc/args";
import type { Commands } from "../ipc/types";
import type { Vault } from "../identity/vault";
import { base64Json } from "./base64";
import { communityOrigin } from "./community";
import { reportRefusal } from "./refusal";
import { send } from "./send";

const WORKFLOW_BYTES = 1024 * 1024;

/** NIP-98 for one repository on this community: a `git clone` token, never a
 * general signing capability. */
async function gitAuthorization(vault: Vault, args: unknown): Promise<string> {
  const origin = communityOrigin(args);
  const requested = text(args, "repository");
  const repository = communityGitRepository(origin, requested);
  if (!repository || repository !== requested)
    throw new Error("Not a repository in this community");
  const { secret } = await vault.identity();
  const event = finalizeEvent(
    {
      kind: 27235,
      created_at: Math.floor(Date.now() / 1000),
      content: "",
      tags: [
        ["u", repository],
        ["method", "GET"],
      ],
    },
    secret,
  );
  return base64Json(event);
}

async function workflowRuns(vault: Vault, args: unknown) {
  const origin = communityOrigin(args);
  const id = text(args, "id");
  const cursor = field(args, "cursor") ?? undefined;
  const path = workflowRunsPath({ id, ...(cursor ? { cursor } : {}) });
  const { secret } = await vault.identity();
  const response = await send({
    url: `${origin}${path}`,
    method: "GET",
    secret,
    limit: WORKFLOW_BYTES,
  });
  reportRefusal(origin, response);
  return response;
}

export function repoCommands(vault: Vault): Commands {
  return {
    relay_git_authorization: (args) => gitAuthorization(vault, args),
    relay_workflow_runs: (args) => workflowRuns(vault, args),
  };
}
