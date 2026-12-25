import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runInSandbox } = vi.hoisted(() => ({
  runInSandbox: vi.fn(async () => ({
    sandboxId: "sbx",
    exitCode: 0,
    stdout: "",
    stderr: "",
    durationMs: 1,
  })),
}));
vi.mock("../lib/sandbox.js", () => ({ runInSandbox }));
vi.mock("../lib/run-log.js", () => ({
  withRunLog: (_base: unknown, action: () => Promise<unknown>) => action(),
}));

import { cmdSandboxRun } from "../commands/sandbox-run.js";

describe("sandbox-run --timeout", () => {
  const before = process.exitCode;

  beforeEach(() => {
    runInSandbox.mockClear();
    vi.stubEnv("E2B_API_KEY", "test-key");
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    process.exitCode = before;
    vi.unstubAllEnvs();
    vi.mocked(console.log).mockRestore();
  });

  it.each(["5m", "abc", "0", "-5"])("refuses %s", async (timeout) => {
    await cmdSandboxRun("echo hi", { timeout });
    expect(runInSandbox).not.toHaveBeenCalled();
  });

  it("passes seconds on as milliseconds", async () => {
    await cmdSandboxRun("echo hi", { timeout: "90" });
    expect(runInSandbox).toHaveBeenCalledWith("echo hi", { timeoutMs: 90_000 });
  });
});
