import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
} from "nostr-tools";
import { expect, it } from "vitest";
import type { Vault } from "../identity/vault";
import { agentCommands } from "./agent-commands";
import { createReads } from "./reads";

it("answers an observer batch in order, with null for a frame that does not decode", async () => {
  const secret = generateSecretKey();
  const viewer = getPublicKey(secret);
  const agent = generateSecretKey();
  const pubkey = getPublicKey(agent);
  const frame = finalizeEvent(
    {
      kind: 24200,
      created_at: Math.floor(Date.now() / 1000),
      tags: [
        ["p", viewer],
        ["agent", pubkey],
        ["frame", "telemetry"],
      ],
      content: nip44.v2.encrypt(
        JSON.stringify({ type: "turn_started" }),
        nip44.v2.utils.getConversationKey(agent, viewer),
      ),
    },
    agent,
  );
  const vault = { identity: async () => ({ secret, viewer }) } as Vault;
  const observe = agentCommands(
    vault,
    createReads(),
  ).relay_agent_observer_batch;

  expect(
    await observe?.({ events: [{ ...frame, content: "tampered" }, frame] }, {}),
  ).toEqual([
    null,
    expect.objectContaining({
      agent: pubkey,
      plaintext: '{"type":"turn_started"}',
    }),
  ]);
});
