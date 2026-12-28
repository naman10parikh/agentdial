import { describe, it, expect, vi, afterEach } from "vitest";
import { BuiltInAgent } from "../lib/built-in-agent.js";
import { normalizeMessage } from "../lib/gateway.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function mockModel() {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ content: [{ type: "text", text: "ok" }] }),
          { status: 200 },
        ),
    );
}

function newAgent(): BuiltInAgent {
  return new BuiltInAgent({
    provider: "anthropic",
    apiKey: "test",
    systemPrompt: "test",
  });
}

function say(agent: BuiltInAgent, from: string, text: string, callId?: string) {
  return agent.handleMessage({
    id: text,
    channel: callId ? "voice" : "web",
    from,
    text,
    timestamp: 1,
    metadata: callId ? { callId } : undefined,
  });
}

describe("BuiltInAgent history for messages that name no sender", () => {
  it.each(["anonymous", "unknown"])(
    "does not give one %s caller's words to the next",
    async (from) => {
      const model = mockModel();
      const agent = newAgent();

      await say(agent, from, "I live at 5 Elm St");
      await say(agent, from, "What do you know about me?");

      const second = String(model.mock.calls[1]![1]!.body);
      expect(second).toContain("What do you know about me?");
      expect(second).not.toContain("5 Elm St");
    },
  );

  it("remembers a caller with no number within the call, and only there", async () => {
    const model = mockModel();
    const agent = newAgent();

    await say(agent, "unknown", "I live at 5 Elm St", "call-1");
    await say(agent, "unknown", "Send a taxi", "call-1");
    await say(agent, "unknown", "What do you know about me?", "call-2");

    expect(String(model.mock.calls[1]![1]!.body)).toContain("5 Elm St");
    expect(String(model.mock.calls[2]![1]!.body)).not.toContain("5 Elm St");
  });

  // Twilio sends "+266696687", ANONYMOUS typed on a phone's keys, for each caller who hides the number
  it.each(["+266696687", "Restricted", ""])(
    "keeps two calls from the hidden number %j apart, and remembers each",
    async (From) => {
      const model = mockModel();
      const agent = newAgent();
      const call = (CallSid: string, SpeechResult: string) =>
        agent.handleMessage(
          normalizeMessage({ From, CallSid, SpeechResult }, "voice"),
        );

      await call("CA1", "I live at 5 Elm St");
      await call("CA2", "What do you know about me?");
      await call("CA1", "Send a taxi");

      expect(String(model.mock.calls[1]![1]!.body)).not.toContain("5 Elm St");
      expect(String(model.mock.calls[2]![1]!.body)).toContain("5 Elm St");
    },
  );

  it("still remembers a named sender", async () => {
    const model = mockModel();
    const agent = newAgent();

    await say(agent, "visitor-1", "I live at 5 Elm St");
    await say(agent, "visitor-1", "What do you know about me?");

    expect(String(model.mock.calls[1]![1]!.body)).toContain("5 Elm St");
  });
});
