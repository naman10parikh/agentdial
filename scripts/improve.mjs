#!/usr/bin/env node
// The scheduled self-improvement loop (dsip.json `loop.steps`). It is deterministic: no model, no
// secret, no network beyond the npm registry. It never commits, pushes or merges; a person reviews
// the proposal it writes and merges any change.
//   review   run the evals and count passing cases
//   extract  compare the count with eval/baseline.json (a drop is a regression)
//   propose  list failing cases and outdated dependencies, write logs/improve/latest.{md,json}
//   try      on a CI runner only, apply the in-range updates and rerun the tests and evals
// `validate` and `ship` happen in a pull request: CI runs the tests and evals, a person merges.
// Exit 1 on a regression, else 0.  Run: npm run improve
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG = {
  name: "AgentDial",
  // A vitest run over the eval folder, reported as JSON.
  evalCmd: (out) => ["npx", ["vitest", "run", "eval", "--reporter=json", `--outputFile=${out}`]],
  baseline: join(ROOT, "eval", "baseline.json"),
  outDir: join(ROOT, "logs", "improve"),
};

function run(cmd, args) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" });
}

function review() {
  const out = join(tmpdir(), `improve-eval-${process.pid}.json`);
  const [cmd, args] = CONFIG.evalCmd(out);
  const res = run(cmd, args);
  if (!existsSync(out)) return { passed: 0, failed: 0, failures: [`eval run produced no report (exit ${res.status})`] };
  const report = JSON.parse(readFileSync(out, "utf8"));
  const failures = (report.testResults ?? []).flatMap((file) =>
    (file.assertionResults ?? []).filter((a) => a.status === "failed").map((a) => a.fullName ?? a.title),
  );
  // A file that cannot load has no failed test to count; only the exit code shows it.
  if (res.status !== 0 && !failures.length) {
    failures.push(`an eval file did not run (exit ${res.status}); see \`npm run eval\``);
  }
  return { passed: report.numPassedTests ?? 0, failed: Math.max(report.numFailedTests ?? 0, failures.length), failures };
}

const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split(/[.-]/).slice(0, 3).map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] || 0) > (y[i] || 0);
  return false;
};

function outdated() {
  const res = run("npm", ["outdated", "--json"]); // exits 1 when anything is outdated
  try {
    const rows = JSON.parse(res.stdout || "{}");
    return Object.entries(rows)
      .map(([pkg, v]) => ({ pkg, current: v.current, wanted: v.wanted, latest: v.latest }))
      .filter((d) => d.current && newer(d.latest, d.current)); // skip uninstalled optional peers and odd tags
  } catch {
    return [];
  }
}

// try: only on a CI runner (a throwaway VM), apply the in-range updates and rerun the tests and evals.
function trial(deps) {
  const inRange = deps.filter((d) => d.wanted && d.wanted !== d.current);
  if (process.env.CI !== "true" || !inRange.length) return null;
  const ok = [["update"], ["test"], ["run", "eval"]].every((args) => run("npm", args).status === 0);
  return { tried: inRange.map((d) => `${d.pkg}@${d.wanted}`), ok };
}

const base = existsSync(CONFIG.baseline) ? JSON.parse(readFileSync(CONFIG.baseline, "utf8")) : { evals_passed: 0 };
const evals = review();
const regression = evals.failed > 0 || evals.passed < (base.evals_passed ?? 0);
const deps = outdated();
const tried = trial(deps);
const proposals = [
  ...(tried
    ? [`In-range updates (${tried.tried.join(", ")}) were tried on the CI runner: tests and evals ${tried.ok ? "pass, so run `npm update` in a pull request" : "fail, so keep the current versions"}.`]
    : []),
  ...evals.failures.map((f) => `Fix the failing eval: ${f}`),
  ...(evals.passed > (base.evals_passed ?? 0) && !evals.failed
    ? [`Raise eval/baseline.json evals_passed from ${base.evals_passed} to ${evals.passed}.`]
    : []),
  ...deps.map((d) => `Upgrade ${d.pkg} from ${d.current ?? "none"} to ${d.latest} (wanted ${d.wanted}), then run the tests and evals.`),
];
const report = {
  repo: CONFIG.name,
  ran: new Date().toISOString(),
  evals: { passed: evals.passed, failed: evals.failed, baseline: base.evals_passed ?? 0 },
  regression,
  trial: tried,
  proposals,
};
mkdirSync(CONFIG.outDir, { recursive: true });
writeFileSync(join(CONFIG.outDir, "latest.json"), JSON.stringify(report, null, 2) + "\n");
const md = [
  `# ${CONFIG.name} improvement proposal`,
  "",
  `Ran ${report.ran}. Evals: ${evals.passed} passed, ${evals.failed} failed (baseline ${report.evals.baseline}).`,
  regression ? "**Regression: do not merge anything until the evals are green again.**" : "No regression.",
  "",
  "## Proposals",
  "",
  ...(proposals.length ? proposals.map((p, i) => `${i + 1}. ${p}`) : ["Nothing to propose today."]),
  "",
  "A person reviews this list. The loop never merges a change.",
].join("\n");
writeFileSync(join(CONFIG.outDir, "latest.md"), md + "\n");
console.log(md);
process.exit(regression ? 1 : 0);
