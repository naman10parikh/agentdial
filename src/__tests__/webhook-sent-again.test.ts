import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-again-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

const { toAgent } = vi.hoisted(() => ({ toAgent: vi.fn() }));
vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: toAgent,
}));

import { handleToolCall } from "../commands/mcp-serve.js";
import { cmdServe } from "../commands/serve.js";
import { saveCredential } from "../lib/credentials.js";

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

const base = { serve: "", gateway_start: "" };

beforeAll(async () => {
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
  await saveCredential("telegram", "webhook_secret", "tg-test");
  await saveCredential("sms", "auth_token", "tw-test");
  const agentUrl = "http://127.0.0.1:9/agent";
  const port = await freePort();
  await cmdServe({ port: String(port), agentUrl, file: "no-such.md" });
  const mcpPort = await freePort();
  await handleToolCall("gateway_start", { port: mcpPort, agent_url: agentUrl });
  base.serve = `http://127.0.0.1:${String(port)}`;
  base.gateway_start = `http://127.0.0.1:${String(mcpPort)}`;
  await vi.waitFor(() => fetch(`${base.serve}/health`));
});

beforeEach(() => {
  let answers = 0;
  toAgent.mockReset().mockImplementation(async () => {
    await new Promise((done) => setTimeout(done, 20));
    return { text: `answer ${String(++answers)}` };
  });
});

async function post(
  url: string,
  headers: Record<string, string>,
  body: string,
): Promise<string> {
  const res = await fetch(url, { method: "POST", headers, body });
  return `${String(res.status)} ${await res.text()}`;
}

function telegram(gateway: keyof typeof base, updateId: number, text = "yes") {
  return post(
    `${base[gateway]}/webhook/telegram`,
    {
      "Content-Type": "application/json",
      "x-telegram-bot-api-secret-token": "tg-test",
    },
    JSON.stringify({
      update_id: updateId,
      message: { text, from: { id: 1 }, chat: { id: 1 } },
    }),
  );
}

describe("a message that the platform sends again", () => {
  it.each(["serve", "gateway_start"] as const)(
    "%s: reaches the agent once, and each delivery gets the answer",
    async (gateway) => {
      const [first, atOnce] = await Promise.all([
        telegram(gateway, 1),
        telegram(gateway, 1),
      ]);
      expect(first).toContain("answer 1");
      expect(atOnce).toBe(first);
      expect(await telegram(gateway, 1)).toBe(first);
      // The same words in a new message are a new message
      expect(await telegram(gateway, 2)).toContain("answer 2");
      expect(toAgent).toHaveBeenCalledTimes(2);
      expect(toAgent.mock.calls.map(([msg]) => msg.id)).toEqual(["1", "2"]);
    },
  );

  it("asks the agent again after an error", async () => {
    toAgent.mockRejectedValueOnce(new Error("Agent returned 503: busy"));
    expect(await telegram("serve", 3)).toMatch(/^500/);
    expect(await telegram("serve", 3)).toContain("answer 1");
  });

  it("holds for email from AgentMail", async () => {
    const send = () =>
      post(
        `${base.serve}/webhook/email`,
        { "Content-Type": "application/json" },
        JSON.stringify({
          event_type: "message.received",
          message: { message_id: "m1", from: "ana@example.com", text: "Hi" },
        }),
      );
    expect(await send()).toContain("answer 1");
    expect(await send()).toContain("answer 1");
    expect(toAgent).toHaveBeenCalledOnce();
  });

  it("holds for a text message from Twilio", async () => {
    const params = { Body: "yes", From: "+15550001111", MessageSid: "SM1" };
    const signed = `${base.serve}/webhook/smsBodyyesFrom+15550001111MessageSidSM1`;
    const send = () =>
      post(
        `${base.serve}/webhook/sms`,
        {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Twilio-Signature": createHmac("sha1", "tw-test")
            .update(signed)
            .digest("base64"),
        },
        new URLSearchParams(params).toString(),
      );
    expect(await send()).toContain("answer 1");
    expect(await send()).toContain("answer 1");
    expect(toAgent).toHaveBeenCalledOnce();
    expect(toAgent.mock.calls[0]![0].id).toBe("SM1");
  });
});
