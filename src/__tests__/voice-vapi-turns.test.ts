import { describe, it, expect, vi } from "vitest";
import { VapiVoiceAdapter } from "../adapters/voice-vapi.js";

describe("VapiVoiceAdapter conversation-update", () => {
  it("runs the agent once per user message, not again on the assistant's turn", async () => {
    const adapter = new VapiVoiceAdapter();
    const handler = vi.fn().mockResolvedValue({ text: "Booked." });
    adapter.onMessage(handler);

    const user = { role: "user", content: "Book a table" };
    const assistant = { role: "assistant", content: "Booked." };

    const first = await adapter.handleWebhook({
      message: {
        type: "conversation-update",
        call: { id: "call-1" },
        conversation: [user],
      },
    });
    const second = await adapter.handleWebhook({
      message: {
        type: "conversation-update",
        call: { id: "call-1" },
        conversation: [user, assistant],
      },
    });

    expect(first).toEqual({ text: "Booked." });
    expect(second).toBeNull();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0].text).toBe("Book a table");
  });
});
