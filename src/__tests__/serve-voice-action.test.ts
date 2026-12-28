import { createHmac } from "node:crypto";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ reply: "It is noon." }));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => ({}),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/credentials.js", () => ({
  getCredential: async (_channel: string, key: string) =>
    key === "auth_token" ? "test-secret" : undefined,
  listConfiguredChannels: async () => [],
  saveCredential: async () => {},
}));
vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: async () => ({ text: state.reply }),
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

/** A Twilio voice request that came through the owner's own HTTPS proxy. */
async function call(params: Record<string, string>): Promise<string> {
  let data = "https://agent.example.com/webhook/voice";
  for (const key of Object.keys(params).sort()) data += key + params[key];
  const res = await fetch(`${base}/webhook/voice`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-Host": "agent.example.com",
      "X-Twilio-Signature": createHmac("sha1", "test-secret")
        .update(data)
        .digest("base64"),
    },
    body: new URLSearchParams(params).toString(),
  });
  expect(res.status).toBe(200);
  return res.text();
}

describe("serve: voice behind the owner's own public address", () => {
  it("does not send the caller's speech to localhost after the greeting", async () => {
    const twiml = await call({ CallSid: "CA1", From: "+15550001111" });
    expect(twiml).toContain("<Gather");
    expect(twiml).not.toContain("localhost");
  });

  it("does not send it to localhost after an answer", async () => {
    const twiml = await call({
      CallSid: "CA1",
      From: "+15550001111",
      SpeechResult: "what time is it",
    });
    expect(twiml).toContain("It is noon.");
    expect(twiml).not.toContain("localhost");
  });

  it("speaks an answer that has a page break, which XML cannot hold", async () => {
    state.reply = "Page 1\fPage 2";
    const twiml = await call({
      CallSid: "CA1",
      From: "+15550001111",
      SpeechResult: "read it to me",
    });
    expect(twiml).toContain(">Page 1 Page 2</Say>");
  });
});
