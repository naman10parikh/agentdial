import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TUNNEL = "https://demo.trycloudflare.com";

const state = vi.hoisted(() => ({
  channels: {} as Record<string, { enabled: boolean }>,
  creds: {} as Record<string, Record<string, string>>,
}));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => ({ channels: state.channels }),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/credentials.js", () => ({
  getCredential: async (channel: string, key: string) =>
    state.creds[channel]?.[key],
  listConfiguredChannels: async () => Object.keys(state.creds),
  saveCredential: async () => {},
}));
vi.mock("../lib/tunnel.js", () => ({
  startTunnel: async () => ({
    url: "https://demo.trycloudflare.com",
    close: () => {},
  }),
}));

import { cmdServe } from "../commands/serve.js";

const twilio = {
  account_sid: "AC-test",
  auth_token: "test-secret",
  phone_number: "+15550001111",
};

let updates: URLSearchParams[] = [];

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

async function serveWithTunnel(): Promise<void> {
  await cmdServe({
    port: String(await freePort()),
    agentUrl: "http://localhost:1/agent",
    file: "/nonexistent/IDENTITY.md",
    tunnel: true,
  });
}

beforeEach(() => {
  updates = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      updates.push(new URLSearchParams(String(init.body)));
    }
    return Response.json({ incoming_phone_numbers: [{ sid: "PN-test" }] });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("serve --tunnel: Twilio webhooks", () => {
  it("registers the voice webhook when only voice is set up", async () => {
    state.channels = {};
    state.creds = { voice: twilio };
    await serveWithTunnel();
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]?.get("VoiceUrl")).toBe(`${TUNNEL}/webhook/voice`);
    expect(updates[0]?.has("SmsUrl")).toBe(false);
  });

  it("leaves the SMS webhook alone when SMS is disabled", async () => {
    state.channels = { sms: { enabled: false } };
    state.creds = { sms: twilio, voice: twilio };
    await serveWithTunnel();
    await vi.waitFor(() => expect(updates.length).toBeGreaterThan(0));
    expect(updates.some((u) => u.has("SmsUrl"))).toBe(false);
  });

  it("still registers both from the SMS credentials", async () => {
    state.channels = {};
    state.creds = { sms: twilio };
    await serveWithTunnel();
    await vi.waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]?.get("SmsUrl")).toBe(`${TUNNEL}/webhook/sms`);
    expect(updates[0]?.get("VoiceUrl")).toBe(`${TUNNEL}/webhook/voice`);
  });

  it("does not take a voice number over from Vapi", async () => {
    state.channels = {};
    state.creds = { voice: { ...twilio, voice_provider: "vapi" } };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await serveWithTunnel();
    await vi.waitFor(() =>
      expect(log.mock.calls.flat().join("\n")).toContain("Vapi"),
    );
    log.mockRestore();
    expect(updates).toHaveLength(0);
  });
});
