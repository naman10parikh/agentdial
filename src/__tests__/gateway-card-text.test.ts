import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-cards-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

const { reply } = vi.hoisted(() => ({
  reply: {
    text: "Here are 2 tables:",
    cards: [{ title: "Luigi", description: "7pm" }, { title: "Sora" }],
  },
}));

vi.mock("../lib/gateway.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/gateway.js")>()),
  routeMessage: async () => reply,
}));

import { cmdServe } from "../commands/serve.js";
import { saveCredential } from "../lib/credentials.js";
import { formatResponse } from "../lib/gateway.js";

const AS_TEXT = "Here are 2 tables:\n\nLuigi\n7pm\n\nSora";

describe("formatResponse with cards", () => {
  it.each(["telegram", "slack", "sms", "whatsapp", "email"] as const)(
    "puts the cards in the %s text",
    (channel) => {
      expect(formatResponse(reply, channel).payload.text).toBe(AS_TEXT);
    },
  );

  it("does not repeat them on Discord, which has embeds", () => {
    const { payload } = formatResponse(reply, "discord");
    expect(payload.content).toBe("Here are 2 tables:");
    expect(payload.embeds).toHaveLength(2);
  });

  it.each(["sms", "whatsapp"] as const)(
    "keeps a %s reply with many cards under Twilio's limit",
    (channel) => {
      const cards = Array.from({ length: 20 }, (_, i) => ({
        title: `Table ${String(i)}`,
        description: "a".repeat(200),
      }));
      const text = String(
        formatResponse({ text: "Here they are:", cards }, channel).payload.text,
      );
      expect(text.length).toBeLessThan(1600);
      expect(text.startsWith("Here they are:\n\nTable 0\n")).toBe(true);
    },
  );

  it.each(["sms", "whatsapp"] as const)(
    "cuts a long %s reply, with or without a card, and never through an emoji",
    (channel) => {
      const emoji = "😀".repeat(1000);
      const card = { title: "Hi", description: emoji };
      const withCard = formatResponse({ text: "", cards: [card] }, channel);
      expect(withCard.payload.text).toBe(`\n\nHi\n${"😀".repeat(795)}...`);
      const alone = formatResponse({ text: `a${emoji}` }, channel);
      expect(alone.payload.text).toBe(`a${"😀".repeat(797)}...`);
    },
  );

  it("keeps a long reply within what Discord and Slack take", () => {
    const text = "😀".repeat(2000);
    const { content } = formatResponse({ text }, "discord").payload;
    expect(content).toBe(`${"😀".repeat(998)}...`);
    const { blocks } = formatResponse({ text }, "slack").payload as {
      blocks: Array<{ text: { text: string } }>;
    };
    const parts = ["😀".repeat(1500), "😀".repeat(500)];
    expect(blocks.map((b) => b.text.text)).toEqual(parts);
  });
});

describe("serve SMS webhook", () => {
  it("answers with the cards in the message", async () => {
    await saveCredential("sms", "auth_token", "twilio-test");
    const probe = createServer();
    await new Promise<void>((done) => probe.listen(0, done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));
    const base = `http://127.0.0.1:${String(port)}`;
    await cmdServe({
      port: String(port),
      agentUrl: "http://127.0.0.1:9/agent",
      file: "no-such-identity.md",
    });
    await vi.waitFor(
      async () => expect((await fetch(`${base}/health`)).ok).toBe(true),
      { timeout: 5000 },
    );

    const signature = createHmac("sha1", "twilio-test")
      .update(`${base}/webhook/sms` + "BodyHi" + "From+15551234567")
      .digest("base64");
    const res = await fetch(`${base}/webhook/sms`, {
      method: "POST",
      headers: { "x-twilio-signature": signature },
      body: new URLSearchParams({ Body: "Hi", From: "+15551234567" }),
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toContain(`<Message>${AS_TEXT}</Message>`);
  });
});
