import { afterEach, describe, expect, it, vi } from "vitest";
import { BuiltInAgent } from "../lib/built-in-agent.js";
import type { GatewayMessage } from "../adapters/types.js";

const RETIRED = ["claude-sonnet-4-20250514", "gpt-4o", "gpt-4o-mini"];

const message: GatewayMessage = {
  id: "1",
  channel: "web",
  from: "user-1",
  text: "hello",
  timestamp: 0,
};

function stubFetch(reply: unknown) {
  const fetchMock = vi.fn(
    async (_url: string, _init: { body: string }) =>
      new Response(JSON.stringify(reply), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () =>
    JSON.parse(fetchMock.mock.calls[0]![1].body) as Record<string, unknown>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BuiltInAgent default models", () => {
  it("calls a live Claude model with room for thinking and returns the text block", async () => {
    const sentBody = stubFetch({
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: "hi there" },
      ],
    });
    const agent = new BuiltInAgent({
      provider: "anthropic",
      apiKey: "test",
      systemPrompt: "Be brief.",
    });

    const response = await agent.handleMessage(message);

    expect(response.text).toBe("hi there");
    expect(RETIRED).not.toContain(sentBody().model);
    expect(sentBody().max_tokens).toBeGreaterThanOrEqual(2048);
  });

  it("calls a live OpenAI model", async () => {
    const sentBody = stubFetch({ choices: [{ message: { content: "ok" } }] });
    const agent = new BuiltInAgent({
      provider: "openai",
      apiKey: "test",
      systemPrompt: "Be brief.",
    });

    await agent.handleMessage(message);

    expect(RETIRED).not.toContain(sentBody().model);
  });

  it("validates an OpenAI key without the deprecated max_tokens field", async () => {
    const sentBody = stubFetch({ choices: [] });

    const result = await BuiltInAgent.validateKey("openai", "test");

    expect(result.valid).toBe(true);
    expect(RETIRED).not.toContain(sentBody().model);
    expect(sentBody()).not.toHaveProperty("max_tokens");
    expect(sentBody().max_completion_tokens).toBeGreaterThan(0);
  });

  it("validates a Claude key against a live model", async () => {
    const sentBody = stubFetch({ content: [] });

    const result = await BuiltInAgent.validateKey("anthropic", "test");

    expect(result.valid).toBe(true);
    expect(RETIRED).not.toContain(sentBody().model);
  });
});
