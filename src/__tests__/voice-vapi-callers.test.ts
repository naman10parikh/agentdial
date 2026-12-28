import { describe, it, expect, vi, afterEach } from "vitest";
import { VapiVoiceAdapter } from "../adapters/voice-vapi.js";
import { BuiltInAgent } from "../lib/built-in-agent.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VapiVoiceAdapter callers with no phone number", () => {
  it("does not put one caller's words in another caller's conversation", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ content: [{ type: "text", text: "ok" }] }),
    );
    const agent = new BuiltInAgent({
      provider: "anthropic",
      apiKey: "test-key",
      systemPrompt: "test",
    });
    const adapter = new VapiVoiceAdapter();
    adapter.onMessage((msg) => agent.handleMessage(msg));

    const say = (callId: string, content: string) =>
      adapter.handleWebhook({
        message: {
          type: "conversation-update",
          call: { id: callId },
          conversation: [{ role: "user", content }],
        },
      });
    await say("call-1", "My PIN is 4821");
    await say("call-2", "What did I tell you?");

    const body = JSON.parse(fetchSpy.mock.calls[1]![1]!.body as string) as {
      messages: Array<{ content: string }>;
    };
    expect(body.messages.map((m) => m.content)).toEqual([
      "What did I tell you?",
    ]);
  });

  it("takes a hidden number for no number: each call is its own sender", async () => {
    const adapter = new VapiVoiceAdapter();
    const handler = vi.fn().mockResolvedValue({ text: "ok" });
    adapter.onMessage(handler);

    // ANONYMOUS typed on a phone's keys: the same for every caller who hides the number
    const customer = { number: "+266696687" };
    for (const id of ["call-1", "call-2"]) {
      await adapter.handleWebhook({
        message: {
          type: "conversation-update",
          call: { id, customer },
          conversation: [{ role: "user", content: "Hi" }],
        },
      });
    }

    expect(handler.mock.calls.map(([msg]) => msg.from)).toEqual([
      "call-1",
      "call-2",
    ]);
  });

  it("keeps the phone number as the sender when there is one", async () => {
    const adapter = new VapiVoiceAdapter();
    const handler = vi.fn().mockResolvedValue({ text: "ok" });
    adapter.onMessage(handler);

    await adapter.handleWebhook({
      message: {
        type: "conversation-update",
        call: { id: "call-1", customer: { number: "+15550001111" } },
        conversation: [{ role: "user", content: "Hi" }],
      },
    });

    expect(handler.mock.calls[0]![0].from).toBe("+15550001111");
  });
});
