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

const { discordConnect } = vi.hoisted(() => ({ discordConnect: vi.fn() }));
vi.mock("../adapters/discord.js", () => ({
  DiscordAdapter: class {
    onMessage(): void {}
    async setup(): Promise<void> {}
    async connect(): Promise<void> {
      discordConnect();
    }
    async status(): Promise<{ connected: boolean }> {
      return { connected: true };
    }
  },
}));

import { cmdServe } from "../commands/serve.js";
import { updateConfig } from "../lib/config.js";
import { saveCredential } from "../lib/credentials.js";

let base = "";

beforeAll(async () => {
  await saveCredential("telegram", "webhook_secret", "tg-test");
  await saveCredential("discord", "bot_token", "dc-test");
  // What `channels remove` saves
  await updateConfig({
    channels: {
      telegram: { channel: "telegram", enabled: false },
      discord: { channel: "discord", enabled: false },
    },
  });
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

describe("serve with disabled channels", () => {
  it("answers no webhook and connects no bot for them", async () => {
    const res = await fetch(`${base}/webhook/telegram`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-telegram-bot-api-secret-token": "tg-test",
      },
      body: JSON.stringify({
        message: { text: "hi", from: { id: 1 }, chat: { id: 1 } },
      }),
    });
    expect(res.status).toBe(403);

    await new Promise((done) => setTimeout(done, 300));
    expect(discordConnect).not.toHaveBeenCalled();
  });
});
