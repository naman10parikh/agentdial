import { describe, it, expect, vi, afterEach } from "vitest";
import { BuiltInAgent } from "../lib/built-in-agent.js";
import { normalizeMessage } from "../lib/gateway.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function update(chatId: number, text: string) {
  return normalizeMessage(
    {
      update_id: 1,
      message: {
        message_id: 1,
        from: { id: 111, first_name: "Ana" },
        chat: { id: chatId },
        date: 1717000000,
        text,
      },
    },
    "telegram",
  );
}

describe("BuiltInAgent history per chat", () => {
  it("keeps a private chat out of a group answer, and remembers it in private", async () => {
    const model = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () =>
          new Response(
            JSON.stringify({ content: [{ type: "text", text: "ok" }] }),
            { status: 200 },
          ),
      );
    const agent = new BuiltInAgent({
      provider: "anthropic",
      apiKey: "test",
      systemPrompt: "test",
    });

    await agent.handleMessage(update(111, "my salary is 90k"));
    await agent.handleMessage(update(-500, "what is on today?"));
    await agent.handleMessage(update(111, "thanks"));

    const body = (call: number) => String(model.mock.calls[call]![1]!.body);
    expect(body(1)).not.toContain("my salary is 90k");
    expect(body(2)).toContain("my salary is 90k");
    expect(body(2)).not.toContain("what is on today?");
  });
});
