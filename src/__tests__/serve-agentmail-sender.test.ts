import { describe, it, expect, vi, beforeAll } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { GatewayMessage } from "../adapters/types.js";

const seen = vi.hoisted(() => [] as unknown[]);

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-serve-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: async (msg: unknown) => {
    seen.push(msg);
    return { text: "pong" };
  },
}));

import { cmdServe } from "../commands/serve.js";

let base = "";

beforeAll(async () => {
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  base = `http://127.0.0.1:${String(port)}`;
  await cmdServe({
    port: String(port),
    agentUrl: "http://127.0.0.1:9/agent",
    file: "no-such-identity.md",
  });
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${base}/health`).catch(() => null);
    if (up?.ok) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error("gateway did not start");
});

describe("serve AgentMail webhooks", () => {
  it.each([
    [{ from: "Jane <jane@example.com>" }, "Jane <jane@example.com>"],
    [{ from_: ["jane@example.com"] }, "jane@example.com"],
  ])("gives the agent the real sender of %j", async (sender, expected) => {
    seen.length = 0;
    const res = await fetch(`${base}/webhook/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_type: "message.received",
        event_id: "evt_1",
        message: {
          inbox_id: "i1",
          message_id: "m1",
          subject: "Order",
          text: "Where is my order?",
          ...sender,
        },
      }),
    });
    expect(res.status).toBe(200);
    const msg = seen[0] as GatewayMessage;
    expect(msg.from).toBe(expected);
    expect(msg.id).toBe("m1");
    expect(msg.text).toBe("Where is my order?");
  });
});
