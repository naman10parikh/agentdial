import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ reply: "" }));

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
  routeMessage: async () => ({ text: state.reply }),
}));

import { cmdServe } from "../commands/serve.js";

let base = "";
let updates = 0; // Telegram numbers each update, and the agent gets each one once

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

async function answer(reply: string): Promise<Record<string, unknown>> {
  state.reply = reply;
  const res = await fetch(`${base}/webhook/telegram`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": "test-secret",
    },
    body: JSON.stringify({
      update_id: ++updates,
      message: { from: { id: 7 }, chat: { id: 7 }, date: 1, text: "hi" },
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}

describe("serve: Telegram replies", () => {
  it.each([
    "Set MAX_RETRIES to 3.",
    "* one item",
    "see [the docs",
    "*Done.* Edit MAX_RETRIES.",
    "```a`",
  ])("sends text that Telegram cannot parse as plain text: %s", async (text) => {
    const payload = await answer(text);
    expect(payload.text).toBe(text);
    expect(payload).not.toHaveProperty("parse_mode");
  });

  it.each([
    "Booked.",
    "*Done.* See `MAX_RETRIES` in [the docs](https://example.com/a_b).",
    "Set MAX\\_RETRIES to 3.",
    "```\nMAX_RETRIES=3\n```",
  ])("keeps Markdown when every mark is closed: %s", async (text) => {
    const payload = await answer(text);
    expect(payload.text).toBe(text);
    expect(payload.parse_mode).toBe("Markdown");
  });
});
