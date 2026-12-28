import { createHmac } from "node:crypto";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ reply: "" }));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => ({}),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/credentials.js", () => ({
  getCredential: async (_channel: string, key: string) =>
    key === "webhook_secret" || key === "auth_token"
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

async function twilioReply(channel: string): Promise<string> {
  const url = `${base}/webhook/${channel}`;
  const params = { Body: "hi", From: "+15550001111" };
  const data = `${url}Body${params.Body}From${params.From}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Twilio-Signature": createHmac("sha1", "test-secret")
        .update(data)
        .digest("base64"),
    },
    body: new URLSearchParams(params).toString(),
  });
  expect(res.status).toBe(200);
  const twiml = await res.text();
  return /<Message>([\s\S]*)<\/Message>/.exec(twiml)?.[1] ?? "";
}

async function telegramReply(): Promise<string> {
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
  return ((await res.json()) as { text: string }).text;
}

describe("serve: replies over the platform's limit", () => {
  it.each(["sms", "whatsapp"])("cuts a long %s reply", async (channel) => {
    state.reply = "a".repeat(3000);
    const text = await twilioReply(channel);
    expect(text.length).toBeLessThan(1600);
    expect(text.endsWith("a...")).toBe(true);
  });

  it("cuts a long Telegram reply", async () => {
    state.reply = "a".repeat(5000);
    const text = await telegramReply();
    expect(text.length).toBeLessThanOrEqual(4096);
    expect(text.endsWith("a...")).toBe(true);
  });

  it("leaves a short reply alone", async () => {
    state.reply = "Reminder set!";
    expect(await twilioReply("sms")).toBe("Reminder set!");
    expect(await telegramReply()).toBe("Reminder set!");
  });
});

describe("serve: a reply with a character XML cannot hold", () => {
  it.each(["sms", "whatsapp"])("still reaches the %s user", async (channel) => {
    // A page break from a PDF and a color code from a terminal
    state.reply = "Page 1\fPage 2 \x1b[31mred";
    expect(await twilioReply(channel)).toBe("Page 1 Page 2  [31mred");
  });
});
