import { describe, it, expect, vi, afterEach } from "vitest";
import { BuiltInAgent } from "../lib/built-in-agent.js";
import type { GatewayMessage } from "../adapters/types.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function message(text: string): GatewayMessage {
  return { id: text, channel: "telegram", from: "user-1", text, timestamp: 1 };
}

describe("BuiltInAgent history", () => {
  it("keeps both exchanges when a new user sends two messages at once", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ content: [{ type: "text", text: "ok" }] }),
    );
    const agent = new BuiltInAgent({
      provider: "anthropic",
      apiKey: "test-key",
      systemPrompt: "test",
    });

    await Promise.all([
      agent.handleMessage(message("My name is Sam")),
      agent.handleMessage(message("Book a table")),
    ]);
    await agent.handleMessage(message("What is my name?"));

    const body = JSON.parse(fetchSpy.mock.calls[2]![1]!.body as string) as {
      messages: Array<{ role: string; content: string }>;
    };
    const asked = body.messages
      .filter((m) => m.role === "user")
      .map((m) => m.content);
    expect(asked).toHaveLength(3);
    expect(asked).toContain("My name is Sam");
    expect(asked).toContain("Book a table");
    expect(asked[2]).toBe("What is my name?");

    // The second message was sent together with the first, not on its own
    const second = JSON.parse(fetchSpy.mock.calls[1]![1]!.body as string) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(second.messages.map((m) => m.content)).toEqual([
      "My name is Sam",
      "Book a table",
    ]);
  });
});
