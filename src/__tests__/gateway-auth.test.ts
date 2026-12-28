import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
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

const { toAgent } = vi.hoisted(() => ({
  toAgent: vi.fn(async (_msg: unknown) => ({ text: "pong" })),
}));

vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: toAgent,
}));

import { GatewayMessageSchema } from "../adapters/types.js";
import { cmdServe, isTrustedCaller } from "../commands/serve.js";
import { saveCredential } from "../lib/credentials.js";
import { validateSvixSignature } from "../lib/webhook-validation.js";

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((done) => probe.listen(0, done));
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  return port;
}

let base = "";

function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** The header a tunnel or proxy adds to a request from outside. */
const OUTSIDE = { "x-forwarded-for": "203.0.113.9" };

beforeAll(async () => {
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
  const port = await freePort();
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

afterEach(() => {
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
});

describe("serve webhook checks", () => {
  const update = {
    message: { text: "hi", from: { id: 1 }, chat: { id: 1 } },
  };

  it.each(["telegram", "slack", "sms", "whatsapp"])(
    "rejects %s when no secret is saved",
    async (channel) => {
      const res = await post(`/webhook/${channel}`, update);
      expect(res.status).toBe(403);
    },
  );

  it.each(["email", "discord", "voice"])(
    "rejects an unsigned %s webhook from outside",
    async (channel) => {
      const res = await post(
        `/webhook/${channel}`,
        { text: "hi", inbox_id: "i", message: { type: "hang" } },
        OUTSIDE,
      );
      expect(res.status).toBe(403);
    },
  );

  it("accepts Telegram with the saved secret only", async () => {
    await saveCredential("telegram", "webhook_secret", "tg-test");
    const header = "x-telegram-bot-api-secret-token";
    const good = await post("/webhook/telegram", update, {
      [header]: "tg-test",
    });
    expect(good.status).toBe(200);
    const bad = await post("/webhook/telegram", update, { [header]: "wrong" });
    expect(bad.status).toBe(403);
  });

  it("accepts Vapi with the saved secret only", async () => {
    await saveCredential("voice", "vapi_webhook_secret", "vapi-test");
    const hang = { message: { type: "hang" } };
    const good = await post("/webhook/voice", hang, {
      ...OUTSIDE,
      "x-vapi-secret": "vapi-test",
    });
    expect(good.status).toBe(200);
    const bad = await post("/webhook/voice", hang, {
      "x-vapi-secret": "wrong",
    });
    expect(bad.status).toBe(403);
  });
});

describe("serve POST /message sign-in", () => {
  const hello = { channel: "web", text: "hello" };

  it("lets in a direct local call when no token is set", async () => {
    expect((await post("/message", hello)).status).toBe(200);
  });

  it("refuses a proxied call and a web page when no token is set", async () => {
    expect((await post("/message", hello, OUTSIDE)).status).toBe(401);
    const page = await post("/message", hello, {
      Origin: "https://example.com",
    });
    expect(page.status).toBe(401);
  });

  it("needs the token once one is set", async () => {
    vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "gw-test");
    expect((await post("/message", hello)).status).toBe(401);
    const good = await post("/message", hello, {
      ...OUTSIDE,
      Authorization: "Bearer gw-test",
    });
    expect(good.status).toBe(200);
  });

  it("trusts no caller without a token when --tunnel is on", () => {
    const req = {
      headers: { host: "localhost:3141" },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as IncomingMessage;
    expect(isTrustedCaller(req)).toBe(true);
    expect(isTrustedCaller(req, true)).toBe(false);
  });
});

describe("serve GET /health", () => {
  it("names the agent's address, which can hold its key, to the owner only", async () => {
    const health = async (headers: Record<string, string> = {}) =>
      (await fetch(`${base}/health`, { headers })).text();
    expect(await health()).toContain("http://127.0.0.1:9/agent");
    for (const headers of [OUTSIDE, { Origin: "https://example.com" }]) {
      expect(await health(headers)).toContain('"status":"ok"');
      expect(await health(headers)).not.toContain("127.0.0.1:9");
    }
  });
});

describe("serve POST /message with less than a full GatewayMessage", () => {
  it("fills it in, and gives the agent the types it expects", async () => {
    const short = { text: "hi", id: 7, userId: 42, timestamp: "today" };
    expect((await post("/message", short)).status).toBe(200);
    const [msg] = toAgent.mock.lastCall!;
    expect(GatewayMessageSchema.parse(msg)).toEqual(msg);
    expect(msg).toMatchObject({ id: "7", channel: "web", from: "42" });
  });
});

describe("validateSvixSignature", () => {
  const key = Buffer.from("svix-test-key");
  const secret = `whsec_${key.toString("base64")}`;
  const sign = (ts: string, body: string): string =>
    "v1," +
    createHmac("sha256", key).update(`id1.${ts}.${body}`).digest("base64");

  it("accepts a signed body, and rejects a changed or old one", () => {
    const now = String(Math.floor(Date.now() / 1000));
    const sig = sign(now, "{}");
    expect(validateSvixSignature(secret, "id1", now, "{}", sig)).toBe(true);
    expect(validateSvixSignature(secret, "id1", now, "{ }", sig)).toBe(false);
    const old = String(Number(now) - 600);
    expect(
      validateSvixSignature(secret, "id1", old, "{}", sign(old, "{}")),
    ).toBe(false);
  });
});
