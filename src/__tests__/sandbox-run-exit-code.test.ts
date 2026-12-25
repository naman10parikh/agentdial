import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runInSandbox } = vi.hoisted(() => ({ runInSandbox: vi.fn() }));
vi.mock("../lib/sandbox.js", () => ({ runInSandbox }));
vi.mock("../lib/run-log.js", () => ({
  withRunLog: (_base: unknown, action: () => Promise<unknown>) => action(),
}));

import { cmdSandboxRun } from "../commands/sandbox-run.js";

const result = (exitCode: number) => ({
  sandboxId: "sbx",
  exitCode,
  stdout: "",
  stderr: "",
  durationMs: 1,
});

describe("sandbox-run exit code", () => {
  const before = process.exitCode;

  beforeEach(() => {
    vi.stubEnv("E2B_API_KEY", "test-key");
    vi.spyOn(console, "log").mockImplementation(() => {});
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.exitCode = before;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Run the command, then clear the exit code so it cannot leak into the test runner. */
  async function exitCodeOf(opts: { json?: boolean }): Promise<unknown> {
    await cmdSandboxRun("anything", opts);
    const code = process.exitCode;
    process.exitCode = undefined;
    return code;
  }

  it("passes on the command's non-zero exit code", async () => {
    runInSandbox.mockResolvedValue(result(3));
    expect(await exitCodeOf({})).toBe(3);
    expect(await exitCodeOf({ json: true })).toBe(3);
  });

  it("exits 1 when the run itself fails", async () => {
    runInSandbox.mockRejectedValue(new Error("timed out"));
    expect(await exitCodeOf({})).toBe(1);
  });

  it("leaves a clean run at 0", async () => {
    runInSandbox.mockResolvedValue(result(0));
    expect(await exitCodeOf({})).toBeUndefined();
  });
});
