import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";

vi.mock("../lib/credentials.js", () => ({
  getCredential: async () => "saved-token",
  saveCredential: async () => undefined,
}));

import { DiscordAdapter } from "../adapters/discord.js";

let client: EventEmitter;

class FakeClient extends EventEmitter {
  channels = { fetch: async () => ({ send: async () => undefined }) };
  constructor() {
    super();
    client = this;
  }
  async login(): Promise<string> {
    return "ok";
  }
}

function message(
  content: string,
  { system = false, files = [] as Array<[string, unknown]> } = {},
) {
  return {
    id: "m1",
    author: { bot: false, username: "jane", id: "42" },
    system,
    content,
    channelId: "c1",
    guildId: "g1",
    createdTimestamp: 1717000000000,
    attachments: new Map(files),
  };
}

describe("Discord system notices", () => {
  it("skips notices and empty messages, and still answers text and files", async () => {
    const adapter = new DiscordAdapter();
    // discord.js is an optional peer dependency and is not installed here
    Object.assign(adapter, {
      loadDiscordJs: async () => ({
        Client: FakeClient,
        GatewayIntentBits: {},
      }),
    });
    const handler = vi.fn(async () => ({ text: "hello" }));
    adapter.onMessage(handler);
    await adapter.connect();

    // A join notice has no text; a new-thread notice carries the thread's name
    client.emit("messageCreate", message("", { system: true }));
    client.emit("messageCreate", message("new-thread", { system: true }));
    client.emit("messageCreate", message(""));
    expect(handler).not.toHaveBeenCalled();

    client.emit("messageCreate", message("hi"));
    client.emit(
      "messageCreate",
      message("", {
        files: [["a1", { url: "https://example.com/a.png", name: "a.png" }]],
      }),
    );
    expect(handler).toHaveBeenCalledTimes(2);
  });
});
