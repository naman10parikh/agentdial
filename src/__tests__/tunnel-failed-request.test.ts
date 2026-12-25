import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));

vi.mock("node:child_process", () => ({
  spawn: spawnMock,
  execSync: vi.fn(),
}));

import { startTunnel } from "../lib/tunnel.js";

function fakeChild(act: (child: ReturnType<typeof build>) => void) {
  const child = build();
  setImmediate(() => act(child));
  return child;
}

function build() {
  return Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    kill: vi.fn(),
  });
}

describe("startTunnel", () => {
  it("does not take the API host in a cloudflared error for the tunnel URL", async () => {
    spawnMock.mockImplementation((cmd: string) =>
      fakeChild((child) => {
        if (cmd === "cloudflared") {
          child.stderr.emit(
            "data",
            Buffer.from(
              'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: no such host\n',
            ),
          );
          child.emit("exit", 1);
        } else {
          child.stdout.emit(
            "data",
            Buffer.from("your url is: https://calm-fox-12.loca.lt\n"),
          );
        }
      }),
    );

    const tunnel = await startTunnel(3141);
    expect(tunnel.url).toBe("https://calm-fox-12.loca.lt");
  });

  it("still reads a real cloudflared URL", async () => {
    spawnMock.mockImplementation(() =>
      fakeChild((child) => {
        child.stderr.emit(
          "data",
          Buffer.from("|  https://api-calm-fox.trycloudflare.com  |\n"),
        );
      }),
    );

    const tunnel = await startTunnel(3141);
    expect(tunnel.url).toBe("https://api-calm-fox.trycloudflare.com");
  });
});
