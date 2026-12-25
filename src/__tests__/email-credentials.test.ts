import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/credentials.js", () => ({
  getCredential: vi.fn().mockResolvedValue(undefined),
  saveCredential: vi.fn().mockResolvedValue(undefined),
}));

import { EmailAdapter } from "../adapters/email.js";

describe("EmailAdapter credentials", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("accepts the names that `channels add email` saves", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("{}", { status: 200 }));

    const adapter = new EmailAdapter();
    await adapter.setup({
      channel: "email",
      enabled: true,
      credentials: { api_key: "SG.test", from_email: "agent@example.com" },
    });
    await adapter.send("user@example.com", { text: "hi" });

    const init = fetchSpy.mock.calls.at(-1)![1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer SG.test",
    );
    const body = JSON.parse(init.body as string) as { from: { email: string } };
    expect(body.from.email).toBe("agent@example.com");
  });
});
