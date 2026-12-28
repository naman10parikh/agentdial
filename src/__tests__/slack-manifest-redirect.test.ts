import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn(async () => undefined),
  saveCredential: vi.fn(),
}));

const authorizeUrls = vi.hoisted(() => [] as string[]);

// Stands in for the browser and the local callback server
vi.mock("../lib/oauth-server.js", () => ({
  startOAuthFlow: async (options: { authorizeUrl: string }) => {
    authorizeUrls.push(options.authorizeUrl);
    return { code: "test-code" };
  },
}));

import { setupSlackOAuth } from "../commands/channel-flows.js";
import { buildSlackManifest } from "../lib/slack-manifest.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("setupSlackOAuth with a config token", () => {
  it("creates the app with the redirect URL it then installs with", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    let redirectUrls: string[] | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).endsWith("/apps.manifest.create")) {
        const { manifest } = JSON.parse(String(init?.body)) as {
          manifest: { oauth_config: { redirect_urls?: string[] } };
        };
        redirectUrls = manifest.oauth_config.redirect_urls;
        return Response.json({
          ok: true,
          app_id: "A_test",
          credentials: { client_id: "1.2", client_secret: "test-secret" },
        });
      }
      return Response.json({
        ok: true,
        access_token: "test-bot-token",
        team: { id: "T_test", name: "Acme" },
      });
    });
    const answers = ["test-config-token", "test-app-token"];
    const rl = {
      question: vi.fn(async () => answers.shift() ?? ""),
    } as unknown as Parameters<typeof setupSlackOAuth>[0];

    await setupSlackOAuth(rl, "Spark");

    const sent = new URL(authorizeUrls[0] ?? "").searchParams.get(
      "redirect_uri",
    );
    expect(sent).toBeTruthy();
    expect(redirectUrls).toEqual([sent]);
  });
});

describe("buildSlackManifest", () => {
  it("cuts a long name without splitting an emoji", () => {
    const { features } = buildSlackManifest(`${"a".repeat(34)}😀`, "");
    expect(features.bot_user.display_name).toBe("a".repeat(34));
  });
});
