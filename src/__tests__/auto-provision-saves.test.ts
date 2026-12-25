import { describe, it, expect, vi, afterEach } from "vitest";
import { rm } from "node:fs/promises";

// Keep the real ~/.agentdial out of the test
vi.mock("../lib/constants.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/constants.js")>();
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const { randomUUID } = await import("node:crypto");
  const dir = join(tmpdir(), `agentdial-provision-${randomUUID()}`);
  return {
    ...actual,
    CONFIG_DIR: dir,
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

import { CONFIG_DIR } from "../lib/constants.js";
import { autoProvision } from "../lib/auth.js";
import { getCredential, saveCredential } from "../lib/credentials.js";

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(CONFIG_DIR, { recursive: true, force: true });
});

describe("autoProvision phone", () => {
  it("saves the bought number's credentials and does not buy a second one", async () => {
    let purchases = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/AvailablePhoneNumbers/")) {
        return Response.json({
          available_phone_numbers: [{ phone_number: "+15550001111" }],
        });
      }
      if (url.endsWith("/IncomingPhoneNumbers.json")) {
        purchases++;
        return Response.json({ phone_number: "+15550001111", sid: "PN_test" });
      }
      return Response.json({
        sid: "AC_sub_test",
        auth_token: "sub-token-test",
        friendly_name: "agentdial-test",
        status: "active",
        owner_account_sid: "AC_master_test",
      });
    });

    const options = {
      userName: "test",
      agentName: "Agent",
      twilioMasterSid: "AC_master_test",
      twilioMasterToken: "master-token-test",
      skipEmail: true,
    };

    const first = await autoProvision(options);
    expect(first.phone).toEqual({ ok: true, number: "+15550001111" });
    for (const ch of ["sms", "voice"] as const) {
      expect(await getCredential(ch, "account_sid")).toBe("AC_sub_test");
      expect(await getCredential(ch, "auth_token")).toBe("sub-token-test");
      expect(await getCredential(ch, "phone_number")).toBe("+15550001111");
    }

    const second = await autoProvision(options);
    expect(purchases).toBe(1);
    expect(second.phone).toBeUndefined();
    expect(second.channels).toContainEqual(
      expect.objectContaining({ channel: "sms", provisioned: false }),
    );
  });

  it("leaves a Twilio account saved only for voice alone and buys nothing", async () => {
    await saveCredential("voice", "account_sid", "AC_own_test");
    await saveCredential("voice", "auth_token", "own-token-test");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("no call expected"));

    await autoProvision({
      userName: "test",
      agentName: "Agent",
      twilioMasterSid: "AC_master_test",
      twilioMasterToken: "master-token-test",
      skipEmail: true,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await getCredential("voice", "account_sid")).toBe("AC_own_test");
    expect(await getCredential("voice", "auth_token")).toBe("own-token-test");
  });
});
