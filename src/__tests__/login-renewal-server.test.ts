import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rm } from "node:fs/promises";

// Keep the real ~/.agentdial out of the test
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: join(tmpdir(), `agentdial-renewal-${randomUUID()}`),
  };
});

// Stands in for the browser and the local callback server
vi.mock("../lib/oauth-server.js", () => ({
  startOAuthFlow: async (options: { authorizeUrl: string }) => ({
    code: "test-code",
    state: new URL(options.authorizeUrl).searchParams.get("state"),
  }),
}));

import { CONFIG_DIR } from "../lib/constants.js";
import { getAuthHeaders, login, saveAuthSession } from "../lib/auth.js";

/** Where each refresh token went, and the client ID beside it. */
const renewals: Array<{ url: string; clientId: string | null }> = [];

beforeEach(() => {
  renewals.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const body = new URLSearchParams(String(init?.body ?? ""));
    if (body.has("refresh_token")) {
      renewals.push({ url: String(input), clientId: body.get("client_id") });
    }
    return Response.json({
      access_token: "test-token",
      refresh_token: "test-refresh-token",
      expires_in: 1, // so the next call has to renew it
      token_type: "Bearer",
      sub: "user_test",
    });
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(CONFIG_DIR, { recursive: true, force: true });
});

describe("the server that renews a login", () => {
  it("is the one that issued it, every time", async () => {
    await login({
      clerkConfig: {
        frontendApi: "https://clerk.example.com",
        publishableKey: "test-client-id",
      },
    });
    await getAuthHeaders();
    await getAuthHeaders();

    const issuer = {
      url: "https://clerk.example.com/oauth/token",
      clientId: "test-client-id",
    };
    expect(renewals).toEqual([issuer, issuer]);
  });

  it("stays the default one for a session saved before the server was noted", async () => {
    await saveAuthSession({
      accessToken: "test-token",
      refreshToken: "test-refresh-token",
      expiresAt: 0,
      userId: "user_test",
    });
    await getAuthHeaders();

    expect(renewals.map((r) => r.url)).toEqual([
      "https://accounts.agentdial.com/oauth/token",
    ]);
  });
});
