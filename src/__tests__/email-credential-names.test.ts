import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = vi.hoisted(() => ({ creds: {} as Record<string, string> }));

vi.mock("../lib/credentials.js", () => ({
  getCredential: async (_channel: string, key: string) => store.creds[key],
  listCredentials: async () => Object.keys(store.creds),
}));

import { emailRecipe } from "../recipes/email.js";

const spellings: Array<[string, Record<string, string>]> = [
  [
    "saved by channels add",
    { api_key: "test-key", from_email: "agent@example.com" },
  ],
  [
    "written by the SendGrid guide",
    { apiKey: "test-key", fromEmail: "agent@example.com" },
  ],
];

describe("email recipe credential names", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("{}", { status: 200 }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const [label, creds] of spellings) {
    it(`verifies with the names ${label}`, async () => {
      store.creds = creds;

      const result = await emailRecipe.verify();
      expect(result.error).toBeUndefined();
      expect(result.ok).toBe(true);
      expect(result.details).toContain("agent@example.com");
    });

    it(`meets prerequisites and runs its steps with the names ${label}`, async () => {
      store.creds = creds;

      for (const prereq of emailRecipe.prerequisites) {
        expect(await prereq.check()).toBe(true);
      }
      for (const step of emailRecipe.steps) {
        await step.action?.();
      }
    });
  }

  it("still fails when no key is saved", async () => {
    store.creds = {};

    expect((await emailRecipe.verify()).ok).toBe(false);
  });
});
