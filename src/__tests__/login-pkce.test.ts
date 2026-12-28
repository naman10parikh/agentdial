import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";

// Keep the real ~/.agentdial out of the test
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: join(tmpdir(), `agentdial-pkce-${randomUUID()}`),
  };
});

const asked = vi.hoisted(() => [] as URLSearchParams[]);

// Stands in for the browser and the local callback server
vi.mock("../lib/oauth-server.js", () => ({
  startOAuthFlow: async (options: { authorizeUrl: string }) => {
    const query = new URL(options.authorizeUrl).searchParams;
    asked.push(query);
    return { code: "test-code", state: query.get("state") };
  },
}));

import { CONFIG_DIR } from "../lib/constants.js";
import { login } from "../lib/auth.js";

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(CONFIG_DIR, { recursive: true, force: true });
});

describe("login with PKCE", () => {
  it("sends the S256 challenge of the verifier it later trades the code with", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const exchanges: URLSearchParams[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/oauth/token")) {
        exchanges.push(new URLSearchParams(String(init?.body)));
      }
      return Response.json({
        access_token: "test-token",
        expires_in: 3600,
        token_type: "Bearer",
        sub: "user_test",
      });
    });

    await login();
    await login();

    for (const [i, query] of asked.entries()) {
      expect(query.get("code_challenge_method")).toBe("S256");
      const verifier = exchanges[i]?.get("code_verifier") ?? "";
      expect(verifier).toMatch(/^[\w.~-]{43,128}$/);
      expect(query.get("code_challenge")).toBe(
        createHash("sha256").update(verifier).digest("base64url"),
      );
    }
    // Each login makes its own
    expect(asked[0]!.get("code_challenge")).not.toBe(
      asked[1]!.get("code_challenge"),
    );
  });
});
