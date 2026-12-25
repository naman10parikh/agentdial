import { execFile } from "node:child_process";
import { platform } from "node:os";

/** Open a page in the default browser. Best effort: every caller prints the address too. */
export function openBrowser(url: string): void {
  // The tests set this, so a test run never opens a page on somebody's screen
  if (process.env["BROWSER"] === "none") return;
  const cmd = platform() === "darwin" ? "open" : "xdg-open";
  // No shell: the URL can hold characters a shell would run
  execFile(cmd, [url], () => {
    /* intentionally silent — browser open is best-effort */
  });
}
