import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ agentCalls: 0 }));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => ({}),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/credentials.js", () => ({
  getCredential: async (channel: string, key: string) =>
    channel === "telegram" && key === "webhook_secret"
      ? "test-secret"
      : undefined,
  listConfiguredChannels: async () => [],
  saveCredential: async () => {},
}));
vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: async () => {
    state.agentCalls += 1;
    return { text: "ok" };
  },
}));

import { cmdServe } from "../commands/serve.js";

let base = "";

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${String(port)}`;
  await cmdServe({
    port: String(port),
    agentUrl: "http://localhost:1/agent",
    file: "/nonexistent/IDENTITY.md",
  });
  await vi.waitFor(() => fetch(`${base}/health`));
});

function post(update: Record<string, unknown>, secret: string) {
  return fetch(`${base}/webhook/telegram`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": secret,
    },
    body: JSON.stringify(update),
  });
}

const sticker = {
  update_id: 1,
  message: {
    from: { id: 7 },
    chat: { id: 7 },
    date: 1,
    sticker: { file_id: "s1" },
  },
};
const blocked = {
  update_id: 2,
  my_chat_member: { from: { id: 7 }, chat: { id: 7 }, date: 1 },
};

describe("serve: Telegram updates with no text", () => {
  it.each([
    ["a sticker", sticker],
    ["a blocked bot", blocked],
  ])("accepts %s once, without calling the agent", async (_name, update) => {
    const res = await post(update, "test-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(state.agentCalls).toBe(0);
  });

  it("still refuses a wrong secret", async () => {
    expect((await post(sticker, "wrong-secret")).status).toBe(403);
  });
});
