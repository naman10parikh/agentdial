import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import type { IncomingMessage } from "node:http";

vi.mock("../lib/credentials.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/credentials.js")>()),
  getCredential: async () => "twilio-test",
}));

import { validateWebhook } from "../commands/serve.js";

describe("serve Twilio form bodies", () => {
  it("accepts a signed message whose text has a space, and rejects a changed one", async () => {
    // Twilio signs the decoded values, sorted by key
    const signature = createHmac("sha1", "twilio-test")
      .update(
        "https://example.com/webhook/sms" +
          "BodyHello there" +
          "From+15551234567",
      )
      .digest("base64");
    const req = {
      url: "/webhook/sms",
      headers: {
        host: "example.com",
        "x-forwarded-proto": "https",
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": signature,
      },
    } as unknown as IncomingMessage;

    // validateWebhook returns true when the request must be rejected
    const good = "Body=Hello+there&From=%2B15551234567";
    expect(await validateWebhook("sms", req, good, 3141)).toBe(false);
    const changed = "Body=Hello+you&From=%2B15551234567";
    expect(await validateWebhook("sms", req, changed, 3141)).toBe(true);
  });
});
