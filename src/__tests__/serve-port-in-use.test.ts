import { createServer } from "node:net";
import type { AddressInfo, Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

const tunnel = vi.hoisted(() => ({ closed: 0 }));

vi.mock("../lib/config.js", () => ({
  loadConfig: async () => ({}),
  updateConfig: async () => ({}),
}));
vi.mock("../lib/credentials.js", () => ({
  getCredential: async () => undefined,
  listConfiguredChannels: async () => [],
  saveCredential: async () => {},
}));
vi.mock("../lib/tunnel.js", () => ({
  startTunnel: async () => ({
    url: "https://demo.trycloudflare.com",
    close: () => {
      tunnel.closed += 1;
    },
  }),
}));

import { cmdServe } from "../commands/serve.js";

let holder: Server | null = null;

afterEach(() => {
  holder?.close();
  vi.restoreAllMocks();
});

describe("serve: the port is taken", () => {
  it("closes the tunnel and exits with 1", async () => {
    const taken = createServer();
    holder = taken;
    await new Promise<void>((resolve) => taken.listen(0, () => resolve()));
    const { port } = taken.address() as AddressInfo;
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as unknown as typeof process.exit);

    await cmdServe({
      port: String(port),
      agentUrl: "http://localhost:1/agent",
      file: "/nonexistent/IDENTITY.md",
      tunnel: true,
    });

    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(tunnel.closed).toBe(1);
  });
});
