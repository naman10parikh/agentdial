import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn().mockResolvedValue("token"),
  saveCredential: vi.fn().mockResolvedValue(undefined),
}));

import { SlackAdapter } from "../adapters/slack.js";

const postMessage = vi.fn().mockResolvedValue({ ok: true });

class FakeSocket {
  on(): void {}
  async start(): Promise<void> {}
  async disconnect(): Promise<void> {}
}
class FakeWeb {
  auth = { test: async () => ({ ok: true }) };
  chat = { postMessage };
}

describe("SlackAdapter blocks", () => {
  it("shows the reply text and the card's buttons", async () => {
    const adapter = new SlackAdapter();
    vi.spyOn(
      adapter as unknown as { loadSdk: () => Promise<unknown> },
      "loadSdk",
    ).mockResolvedValue({ SM: FakeSocket, WC: FakeWeb });
    await adapter.connect();

    await adapter.send("C1", {
      text: "Your table is booked for 7pm",
      cards: [
        {
          title: "Booking",
          actions: [
            { label: "View", type: "url", value: "https://example.com" },
          ],
        },
      ],
    });

    const { blocks } = postMessage.mock.calls[0]![0] as { blocks: unknown[] };
    expect(blocks[0]).toEqual({
      type: "section",
      text: { type: "mrkdwn", text: "Your table is booked for 7pm" },
    });
    expect(blocks).toContainEqual({
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "View" },
          url: "https://example.com",
        },
      ],
    });
  });

  it("splits a long reply and a long card description into sections, never through an emoji", async () => {
    const adapter = new SlackAdapter();
    Object.assign(adapter, { webClient: new FakeWeb() });
    const long = `a${"😀".repeat(2000)}`;
    await adapter.send("C1", {
      text: long,
      cards: [{ title: "Menu", description: long }],
    });

    const { blocks } = postMessage.mock.lastCall![0] as {
      blocks: Array<{ type: string; text: { text: string } }>;
    };
    const parts = [`a${"😀".repeat(1499)}`, "😀".repeat(501)];
    expect(
      blocks.filter((b) => b.type === "section").map((b) => b.text.text),
    ).toEqual([...parts, ...parts]);
  });
});
