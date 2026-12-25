import { createHmac } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { describe, it, expect, vi, beforeEach } from "vitest";

const store = vi.hoisted(() => ({
  creds: {} as Record<string, Record<string, string>>,
}));

vi.mock("../lib/credentials.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/credentials.js")>()),
  getCredential: vi.fn(
    async (channel: string, key: string) => store.creds[channel]?.[key],
  ),
}));

import { validateWebhook } from "../commands/serve.js";

const PARAMS: Record<string, string> = {
  Body: "hello",
  From: "whatsapp:+15551234567",
};
const RAW_BODY = new URLSearchParams(PARAMS).toString();

function signedRequest(authToken: string): IncomingMessage {
  const data =
    "https://gateway.example.com/webhook/whatsapp" +
    Object.keys(PARAMS)
      .sort()
      .map((key) => key + PARAMS[key])
      .join("");
  return {
    url: "/webhook/whatsapp",
    headers: {
      host: "gateway.example.com",
      "x-forwarded-proto": "https",
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": createHmac("sha1", authToken)
        .update(data)
        .digest("base64"),
    },
  } as unknown as IncomingMessage;
}

describe("WhatsApp on the saved SMS credentials", () => {
  beforeEach(() => {
    store.creds = {
      sms: { auth_token: "sms-test-token" },
      whatsapp: { phone_number: "+15550001111" },
    };
  });

  it("accepts a webhook signed with the shared SMS auth token", async () => {
    const rejected = await validateWebhook(
      "whatsapp",
      signedRequest("sms-test-token"),
      RAW_BODY,
      3141,
    );
    expect(rejected).toBe(false);
  });

  it("still refuses a wrong signature, and any webhook when no token is saved", async () => {
    expect(
      await validateWebhook(
        "whatsapp",
        signedRequest("wrong-token"),
        RAW_BODY,
        3141,
      ),
    ).toBe(true);
    store.creds = {};
    expect(
      await validateWebhook(
        "whatsapp",
        signedRequest("sms-test-token"),
        RAW_BODY,
        3141,
      ),
    ).toBe(true);
  });

  it("prefers WhatsApp's own auth token", async () => {
    store.creds["whatsapp"] = { auth_token: "whatsapp-test-token" };
    expect(
      await validateWebhook(
        "whatsapp",
        signedRequest("sms-test-token"),
        RAW_BODY,
        3141,
      ),
    ).toBe(true);
  });
});
