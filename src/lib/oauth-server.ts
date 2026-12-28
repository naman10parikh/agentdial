/**
 * Temporary local HTTP server for OAuth callbacks.
 * Like `gh auth login` — opens browser, waits for callback, returns code.
 */

import { createServer, type Server, type ServerResponse } from "node:http";
import { URL } from "node:url";
import { openBrowser } from "./open-browser.js";

export interface OAuthResult {
  code: string;
  state?: string;
}

const DEFAULT_PORT = 7891;
const DEFAULT_TIMEOUT = 120_000; // 2 minutes

const DEFAULT_SUCCESS_HTML = `
<!DOCTYPE html>
<html>
<head><title>Authorization Complete</title></head>
<body style="background:#141312;color:#E5E7EB;font-family:system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
  <div style="text-align:center">
    <h1 style="color:#8B5CF6">Authorization Successful</h1>
    <p>You can close this tab and return to your terminal.</p>
  </div>
</body>
</html>
`;

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function startOAuthFlow(options: {
  authorizeUrl: string;
  port?: number;
  timeout?: number;
  successHtml?: string;
}): Promise<OAuthResult> {
  const port = options.port ?? DEFAULT_PORT;
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const successHtml = options.successHtml ?? DEFAULT_SUCCESS_HTML;
  const expectedState = new URL(options.authorizeUrl).searchParams.get("state");

  return new Promise<OAuthResult>((resolve, reject) => {
    let server: Server | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      if (server) {
        server.close();
        server = null;
      }
    };

    // The last answer: stop only once the page has left, or the browser shows a broken connection
    const finish = (
      res: ServerResponse,
      status: number,
      html: string,
      settle: () => void,
    ): void => {
      res.once("close", () => {
        cleanup();
        settle();
      });
      res.writeHead(status, {
        "Content-Type": "text/html",
        Connection: "close",
      });
      res.end(html);
    };

    server = createServer((req, res) => {
      if (!req.url) {
        res.writeHead(404);
        res.end();
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(req.url, `http://localhost:${port}`);
      } catch {
        // Not an address, "//" for one. Thrown from here, it would stop the whole program
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      if (!parsed.pathname.endsWith("/callback")) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const code = parsed.searchParams.get("code");
      const state = parsed.searchParams.get("state") ?? undefined;
      const error = parsed.searchParams.get("error");

      // A callback without the state we sent is not ours: refuse it and keep waiting
      if (expectedState && state !== expectedState) {
        res.writeHead(400, { "Content-Type": "text/html" });
        res.end("<h1>State mismatch</h1>");
        return;
      }

      if (error) {
        finish(res, 400, `<h1>Authorization failed: ${escapeHtml(error)}</h1>`, () =>
          reject(new Error(`OAuth error: ${error}`)),
        );
        return;
      }

      if (!code) {
        res.writeHead(400, { "Content-Type": "text/html" });
        res.end("<h1>Missing authorization code</h1>");
        return;
      }

      finish(res, 200, successHtml, () => resolve({ code, state }));
    });

    // This machine only: a browser finds it at the localhost redirect address
    server.listen(port, "127.0.0.1", () => {
      // stderr, because stdout carries the MCP protocol when auth_login runs this
      console.error(
        `  If the browser doesn't open, visit: ${options.authorizeUrl}`,
      );
      openBrowser(options.authorizeUrl);
    });

    server.on("error", (err: NodeJS.ErrnoException) => {
      cleanup();
      if (err.code === "EADDRINUSE") {
        reject(
          new Error(
            `Port ${port} is already in use. Close the other process or use a different port.`,
          ),
        );
      } else {
        reject(err);
      }
    });

    timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          `OAuth flow timed out after ${timeout / 1000}s. No callback received.`,
        ),
      );
    }, timeout);
  });
}
