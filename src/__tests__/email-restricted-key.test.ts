import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn().mockResolvedValue(undefined),
  saveCredential: vi.fn().mockResolvedValue(undefined),
}));

import { EmailAdapter } from "../adapters/email.js";

describe("EmailAdapter with a key limited to Mail Send", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts the key in setup, test and status", async () => {
    // SendGrid refuses /user/profile to such a key, and lists its scopes on /scopes
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      String(url).endsWith("/scopes")
        ? new Response('{"scopes":["mail.send"]}', { status: 200 })
        : new Response('{"errors":[{"message":"access forbidden"}]}', {
            status: 403,
          }),
    );

    const adapter = new EmailAdapter();
    await adapter.setup({
      channel: "email",
      enabled: true,
      credentials: { apiKey: "SG.test", fromEmail: "agent@example.com" },
    });
    await adapter.connect();

    expect(await adapter.test()).toEqual({ ok: true });
    expect((await adapter.status()).connected).toBe(true);
  });
});
