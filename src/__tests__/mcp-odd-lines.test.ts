/** A line that is not a request must not stop the MCP server, and a notification gets no answer. */
import { PassThrough } from "node:stream";
import { beforeAll, expect, it, vi } from "vitest";

// Keep every read and write in a temporary folder, never the real ~/.agentdial
vi.mock("../lib/constants.js", async (importOriginal) => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "agentdial-odd-"));
  return {
    ...(await importOriginal<typeof import("../lib/constants.js")>()),
    CONFIG_DIR: dir,
    CONFIG_FILE: join(dir, "config.json"),
    CREDENTIALS_DIR: join(dir, "credentials"),
  };
});

const stdin = new PassThrough();
let printed = "";

beforeAll(async () => {
  // The server reads stdin as soon as it loads, so give it a stream of our own
  Object.defineProperty(process, "stdin", { value: stdin });
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  await import("../commands/mcp-serve.js");
});

/** Send one line, then a request, and give back all that was printed until the request's answer. */
async function send(line: string): Promise<string> {
  printed = "";
  stdin.write(`${line}\n{"jsonrpc":"2.0","id":"next","method":"ping"}\n`);
  await vi.waitFor(() => expect(printed).toContain('"id":"next"'));
  return printed;
}

it("refuses a line that is JSON but no request, and goes on", async () => {
  for (const line of ["null", "12", "[]"]) {
    expect(await send(line)).toContain('"code":-32600');
  }
  expect(await send("not JSON")).toContain('"code":-32700');
});

it("says that a call failed: an unknown tool, and a tool that cannot do it", async () => {
  const call = (params: unknown) =>
    send(
      JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params }),
    );
  for (const params of [{ name: "toString" }, { name: { a: 1 } }, "x"]) {
    expect(await call(params)).toContain('"code":-32602');
  }
  const refused = await call({
    name: "channel_add",
    arguments: { channel: "fax" },
  });
  expect(refused).toContain('"isError":true');
});

it("answers a tool call without params", async () => {
  const answer = await send('{"jsonrpc":"2.0","id":3,"method":"tools/call"}');
  expect(answer).toContain('"id":3');
});

it("gives a notification no answer", async () => {
  const cancelled = '{"jsonrpc":"2.0","method":"notifications/cancelled"}';
  expect((await send(cancelled)).trim().split("\n")).toHaveLength(1);
});
