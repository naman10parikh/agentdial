import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn().mockResolvedValue("token"),
  saveCredential: vi.fn().mockResolvedValue(undefined),
}));

import { SlackAdapter } from "../adapters/slack.js";

const postMessage = vi.fn().mockResolvedValue({ ok: true });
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
  chat = { postMessage };
}

describe("SlackAdapter threads", () => {
  it("answers in the thread the message was written in", async () => {
    const adapter = new SlackAdapter();
    vi.spyOn(
      adapter as unknown as { loadSdk: () => Promise<unknown> },
      "loadSdk",
    ).mockResolvedValue({ SM: FakeSocket, WC: FakeWeb });
    adapter.onMessage(async () => ({ text: "answer" }));
    await adapter.connect();

    onSlackMessage({
      event: {
        type: "message",
        text: "question",
        user: "U1",
        channel: "C1",
        ts: "1717000200.000200",
        thread_ts: "1717000100.000100",
      },
    });
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledOnce());

    expect(postMessage.mock.calls[0]![0]).toMatchObject({
      channel: "C1",
      text: "answer",
      thread_ts: "1717000100.000100",
    });
  });
});
