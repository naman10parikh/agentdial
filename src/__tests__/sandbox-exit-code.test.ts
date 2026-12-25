import { describe, it, expect, vi, beforeEach } from "vitest";

const { runMock, killMock } = vi.hoisted(() => ({
  runMock: vi.fn(),
  killMock: vi.fn(),
}));

// Same behaviour as the real SDK: commands.run throws CommandExitError on a non-zero exit
vi.mock("@e2b/sdk", () => {
  class CommandExitError extends Error {
    constructor(result: { exitCode: number; stdout: string; stderr: string }) {
      super(`exit status ${String(result.exitCode)}`);
      Object.assign(this, result);
    }
  }
  return {
    CommandExitError,
    Sandbox: {
      create: vi.fn(async () => ({
        sandboxId: "sbx-1",
        commands: { run: runMock },
        kill: killMock,
      })),
    },
  };
});

import { CommandExitError } from "@e2b/sdk";
import { runInSandbox } from "../lib/sandbox.js";

describe("runInSandbox", () => {
  beforeEach(() => {
    runMock.mockReset();
    killMock.mockReset();
    killMock.mockResolvedValue(true);
  });

  it("returns the exit code and output of a command that fails", async () => {
    runMock.mockRejectedValue(
      new CommandExitError({ exitCode: 3, stdout: "partial\n", stderr: "why\n" }),
    );

    const result = await runInSandbox("exit 3", { apiKey: "test" });

    expect(result).toMatchObject({
      sandboxId: "sbx-1",
      exitCode: 3,
      stdout: "partial\n",
      stderr: "why\n",
    });
    expect(killMock).toHaveBeenCalledOnce();
  });

  it("still throws when the sandbox itself fails", async () => {
    runMock.mockRejectedValue(new Error("sandbox timed out"));

    await expect(runInSandbox("sleep 99", { apiKey: "test" })).rejects.toThrow(
      "sandbox timed out",
    );
    expect(killMock).toHaveBeenCalledOnce();
  });
});
