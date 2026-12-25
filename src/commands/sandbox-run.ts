import { runInSandbox } from "../lib/sandbox.js";
import { withRunLog } from "../lib/run-log.js";
import { heading, info, success, error, warn } from "../lib/ui.js";

/**
 * `agentdial sandbox-run "<command>"` — execute an agent/user-supplied command in
 * an isolated E2B Firecracker microVM, NOT on the host.
 *
 * This is agentdial's untrusted-code escape hatch: when an inbound message asks
 * the agent to run something, the host (which holds the agent's identity and
 * channel credentials) must never execute it. We boot a fresh sandbox, run the
 * command inside it, capture stdout/stderr/exitCode, log the run to the
 * observability spine (logs/runs.jsonl), and tear the sandbox down.
 */
export async function cmdSandboxRun(
  command: string,
  opts: { timeout?: string; template?: string; json?: boolean },
): Promise<void> {
  const timeoutMs = opts.timeout ? Number(opts.timeout) * 1000 : undefined;
  if (timeoutMs !== undefined && !(Number.isFinite(timeoutMs) && timeoutMs > 0)) {
    error(`Invalid timeout: ${String(opts.timeout)}. Give a number of seconds above 0.`);
    process.exitCode = 1;
    return;
  }

  if (!process.env["E2B_API_KEY"]) {
    process.exitCode = 1;
    error("E2B_API_KEY is not set.");
    info("Add it to .env to run untrusted code in an isolated sandbox.");
    info("Get a key at https://e2b.dev/dashboard");
    return;
  }

  if (!opts.json) {
    heading("Sandbox Run (E2B Firecracker microVM)");
    info(`command: ${command}`);
    info("booting isolated sandbox — host never executes this command...");
  }

  try {
    // The run is wrapped in the observability spine so every sandbox execution
    // is timed and appended to logs/runs.jsonl (duration + ok/error outcome).
    // The exit code is logged too: a command can fail without the run throwing.
    const meta: Record<string, number> = {};
    const result = await withRunLog(
      { kind: "cli", command: "sandbox-run", meta },
      async () => {
        const run = await runInSandbox(command, {
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          ...(opts.template ? { template: opts.template } : {}),
        });
        meta["exitCode"] = run.exitCode;
        return run;
      },
    );

    // A script that calls this must see the command's own failure
    if (result.exitCode !== 0) process.exitCode = result.exitCode;

    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    const report = result.exitCode === 0 ? success : error;
    report(`sandbox ${result.sandboxId} — exit ${String(result.exitCode)} in ${String(result.durationMs)}ms`);
    console.log("");
    if (result.stdout.trim()) {
      info("stdout:");
      console.log(result.stdout.replace(/\n$/, ""));
    }
    if (result.stderr.trim()) {
      warn("stderr:");
      console.log(result.stderr.replace(/\n$/, ""));
    }
    console.log("");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.exitCode = 1;
    error(`Sandbox run failed: ${msg}`);
  }
}
