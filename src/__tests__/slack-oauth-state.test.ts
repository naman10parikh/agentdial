import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async () => undefined),
  saveCredential: vi.fn(),
}));

const flow = vi.hoisted(() => ({ authorizeUrl: "", port: 0 }));

// The real callback server, on a free port instead of the fixed one
vi.mock("../lib/oauth-server.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../lib/oauth-server.js")>();
  return {
    startOAuthFlow: (options: Parameters<typeof actual.startOAuthFlow>[0]) => {
      flow.authorizeUrl = options.authorizeUrl;
      return actual.startOAuthFlow({ ...options, port: flow.port });
    },
  };
});

import { setupSlackOAuth } from "../commands/channel-flows.js";

const callServer = globalThis.fetch;

/** Run the setup up to the point where it waits for Slack's reply. */
async function startInstall() {
  flow.authorizeUrl = "";
  flow.port = 9500 + Math.floor(Math.random() * 400);
  const answers = ["test-config-token", "test-app-token"];
  const rl = {
    question: vi.fn(async () => answers.shift() ?? ""),
  } as unknown as Parameters<typeof setupSlackOAuth>[0];

  const done = setupSlackOAuth(rl, "Spark");
  await vi.waitFor(() => expect(flow.authorizeUrl).not.toBe(""));
  await new Promise((r) => setTimeout(r, 200));
  return {
    done,
    reply: `http://127.0.0.1:${String(flow.port)}/callback`,
    state: new URL(flow.authorizeUrl).searchParams.get("state") ?? "",
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("setupSlackOAuth install reply", () => {
  it("refuses a reply without the state it sent, and sends a new state each time", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const exchanged: Array<string | null> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/apps.manifest.create")) {
        return Response.json({
          ok: true,
          app_id: "A_test",
          credentials: { client_id: "1.2", client_secret: "test-secret" },
        });
      }
      exchanged.push(new URLSearchParams(String(init?.body)).get("code"));
      return Response.json({
        ok: true,
        access_token: "test-bot-token",
        team: { id: "T_test", name: "Acme" },
      });
    });

    const first = await startInstall();
    const forged = await callServer(`${first.reply}?code=forged`);
    expect(forged.status).toBe(400);
    await callServer(`${first.reply}?code=real&state=${first.state}`);
    expect(await first.done).toBe(true);
    expect(exchanged).toEqual(["real"]);

    // A state that never changes could be guessed
    const second = await startInstall();
    await callServer(`${second.reply}?code=real&state=${second.state}`);
    await second.done;
    expect(second.state).not.toBe(first.state);
  });
});
