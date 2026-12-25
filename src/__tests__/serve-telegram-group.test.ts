import { describe, it, expect, vi, beforeAll } from "vitest";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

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
  routeMessage: async () => ({ text: "pong" }),
}));

import { cmdServe } from "../commands/serve.js";
import { saveCredential } from "../lib/credentials.js";

let base = "";

beforeAll(async () => {
  await saveCredential("telegram", "webhook_secret", "tg-test");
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

describe("serve Telegram replies", () => {
  it("answers a group message in the group, not to the sender", async () => {
    const res = await fetch(`${base}/webhook/telegram`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "tg-test",
      },
      body: JSON.stringify({
        update_id: 1,
        message: { text: "/ask hi", from: { id: 42 }, chat: { id: -1001 } },
      }),
    });
    expect(res.status).toBe(200);
    const reply = (await res.json()) as { chat_id: number | string };
    expect(String(reply.chat_id)).toBe("-1001");
  });
});
