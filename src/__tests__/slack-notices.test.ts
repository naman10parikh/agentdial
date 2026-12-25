import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn().mockResolvedValue("token"),
  saveCredential: vi.fn().mockResolvedValue(undefined),
}));

import { SlackAdapter } from "../adapters/slack.js";

let onSlackMessage: (raw: unknown) => void = () => {};

class FakeSocket {
  on(_event: string, handler: (raw: unknown) => void): void {
    onSlackMessage = handler;
  }
  async start(): Promise<void> {}
  async disconnect(): Promise<void> {}
}
class FakeWeb {
  auth = { test: async () => ({ ok: true }) };
  chat = { postMessage: async () => ({ ok: true }) };
}

describe("SlackAdapter notices", () => {
  it("does not send Slack's own notices to the agent", async () => {
    const adapter = new SlackAdapter();
    vi.spyOn(
      adapter as unknown as { loadSdk: () => Promise<unknown> },
      "loadSdk",
    ).mockResolvedValue({ SM: FakeSocket, WC: FakeWeb });
    const handler = vi.fn().mockResolvedValue({ text: "answer" });
    adapter.onMessage(handler);
    await adapter.connect();

    const event = { type: "message", user: "U1", channel: "C1" };
    onSlackMessage({
      event: {
        ...event,
        subtype: "channel_join",
        text: "<@U1> has joined the channel",
      },
    });
    expect(handler).not.toHaveBeenCalled();

    onSlackMessage({ event: { ...event, text: "hello" } });
    onSlackMessage({
      event: { ...event, subtype: "file_share", text: "see this file" },
    });
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
