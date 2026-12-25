import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async (channel: string, key: string) =>
    store.get(`${channel}.${key}`),
  ),
  saveCredential: vi.fn(async (channel: string, key: string, value: string) => {
    store.set(`${channel}.${key}`, value);
  }),
}));

// Setup opens Slack in a browser; keep the test from doing so
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  exec: vi.fn(),
}));

import { setupSlack, setupSlackOAuth } from "../commands/channel-flows.js";

function answering(...answers: string[]): Parameters<typeof setupSlack>[0] {
  return {
    question: vi.fn(async () => answers.shift() ?? ""),
  } as unknown as Parameters<typeof setupSlack>[0];
}

beforeEach(() => {
  store.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ ok: true, team: "Acme", user: "bot" }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("slack setup and the app token the gateway needs", () => {
  it("does not report success without it", async () => {
    expect(await setupSlack(answering("test-bot-token", ""))).toBe(false);
  });

  it("reports success with it", async () => {
    expect(
      await setupSlack(answering("test-bot-token", "test-app-token")),
    ).toBe(true);
    expect(store.get("slack.app_token")).toBe("test-app-token");
  });

  it("asks for it on a second run when only the bot token was saved", async () => {
    store.set("slack.bot_token", "test-bot-token");

    expect(await setupSlackOAuth(answering(""), "Spark")).toBe(false);
    expect(await setupSlackOAuth(answering("test-app-token"), "Spark")).toBe(
      true,
    );
    expect(store.get("slack.app_token")).toBe("test-app-token");
  });
});
