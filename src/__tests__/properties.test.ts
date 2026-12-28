/** Rules that hold for any input, tried on thousands made up here. A failure prints its input. */
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { DiscordAdapter } from "../adapters/discord.js";
import { SlackAdapter } from "../adapters/slack.js";
import type { ChannelType } from "../adapters/types.js";
import { formatResponse } from "../lib/gateway.js";
import { startOAuthFlow } from "../lib/oauth-server.js";
import { escapeXml } from "../lib/twilio.js";

/** The same inputs on every run, so a failure comes back. */
function seeded(state: number) {
  const below = (n: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
  const pick = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const mix = (items: readonly string[], most: number) =>
    Array.from({ length: below(most + 1) }, () => pick(items)).join("");
  return { below, pick, mix };
}

const KEYS = ["auth.json", "agent.json", "credentials", "credentials/sms.json"];
const OTHERS = ["work/auth.json", "credentials/sms.json", "agentdial/agent.json"];
const hook = readFileSync(new URL("../../hooks/guard-credentials.cjs", import.meta.url), "utf-8");
// The hook's own code, run in this process: to start it thousands of times is slow
const runHook = new Function("process", "require", hook.replace(/^#!.*/, ""));

function denied(tool_name: string, tool_input: object, cwd: string): boolean {
  const on: Record<string, (chunk?: string) => void> = {};
  let out = "";
  const stdin = { on: (event: string, run: () => void) => (on[event] = run) };
  runHook({ stdin, stdout: { write: (text: string) => (out += text) } }, createRequire(import.meta.url));
  on.data!(JSON.stringify({ tool_name, tool_input, cwd }));
  on.end!();
  return out.includes('"deny"');
}

it("refuses a call on a stored key, however its path is written", () => {
  const { below, pick } = seeded(1);
  for (let i = 0; i < 1000; i++) {
    const isKey = below(3) > 0;
    const file = isKey ? `.agentdial/${pick(KEYS)}` : pick(OTHERS);
    // macOS also opens a file by its name in capitals
    const names = `Users/ana/${file}`.split("/").map((n) => (below(4) ? n : n.toUpperCase()));
    const depth = below(names.length); // how much of the path is the session's own folder
    const cwd = `/${names.slice(0, depth).join("/")}`;
    const rest = names.slice(depth).map((n) => pick(["", "", "/", "./", "x/../"]) + n);
    const path = (depth ? "" : "/") + rest.join("/").replace(/^\/+/, "");
    const [tool, input] = pick([
      [pick(["Read", "Edit", "Write"]), { file_path: path }],
      ["Grep", { pattern: "token", path }],
      ["Bash", { command: `${pick(["cat", "cp -r", "base64 <"])} ${path}` }],
    ] as const);
    expect(denied(tool, input, cwd), JSON.stringify({ tool, input, cwd })).toBe(isKey);
  }
});

const TEXT = ["", "a", " two words ", "\n", "é", "日本語", "مرحبا", "😀", "👩‍👧", "&", "<b>", '"', "'"];
TEXT.push("*", "_", "`", "[", "-1", "0.5", "1e999", "NaN", "\0", "\f", "\x1b[31m", "\u{ffff}");
TEXT.push("x".repeat(700), "😀".repeat(500), "a😀".repeat(900), "😀".repeat(2500));
const NOT_XML = /[^\t\n\r\x20-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]|<|&(?!\w+;)/u;

it("sends a reply the platform can take, whatever the agent answers", async () => {
  const { below, mix } = seeded(2);
  const sent = { content: "", text: "", blocks: [] as Array<{ type: string; text: { text: string } }> };
  const keep = async (message: object) => void Object.assign(sent, message);
  const discord = new DiscordAdapter();
  Object.assign(discord, { client: { channels: { fetch: async () => ({ send: keep }) } } });
  const slack = new SlackAdapter();
  Object.assign(slack, { webClient: { chat: { postMessage: keep } } });
  const inSections = ({ blocks }: typeof sent) =>
    blocks.filter((b) => b.type === "section").map((b) => b.text.text);
  for (let i = 0; i < 1000; i++) {
    const text = mix(TEXT, 6);
    const cards = [{ title: mix(TEXT, 3), description: mix(TEXT, 5) }];
    const reply = { text, cards: below(2) ? cards : undefined };
    await discord.send("c1", reply);
    await slack.send("C1", { text, cards });
    const made = (to: ChannelType) => formatResponse(reply, to).payload as typeof sent;
    const messages: Array<[number, string[]]> = [[2000, [sent.content]], [3000, inSections(sent)]];
    messages.push([2000, [made("discord").content]], [3000, inSections(made("slack"))]);
    messages.push([4096, [made("telegram").text]], [1599, [made("sms").text]], [1599, [made("whatsapp").text]]);
    for (const [limit, parts] of messages) {
      const fault = parts.map((part) => part.length > limit ? "over the limit"
        : Buffer.from(part).toString() !== part ? "half an emoji"
        : NOT_XML.test(escapeXml(part)) ? "not XML" : "").find(Boolean)
        ?? (parts.join("").startsWith(text.slice(0, 1000)) ? "" : "text lost");
      if (fault) expect.fail(`${fault}, ${limit}: ${JSON.stringify({ reply, cards })}`);
    }
  }
});

const PATH = ["/", "callback", "?", "&", "code=x", "state=", "state=theirs", "error=denied", "%zz"];
PATH.push("%", ":", "@", "[", "\\", "#", "*", "..", "%F0%9F%98%80", "9".repeat(3000));

it("ends a sign-in only for the callback that brings our state back", async () => {
  const port = 10_000 + Math.floor(Math.random() * 900); // no other test uses these
  const flow = startOAuthFlow({ authorizeUrl: "https://a.test/?state=ours", port, timeout: 20_000 });
  const ended = vi.fn();
  void flow.then(ended, ended);
  const get = (path: string) => new Promise<number>((resolve) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => resolve(res.resume().statusCode ?? 0));
    req.setTimeout(5000, () => resolve(0)).on("error", () => resolve(0)).end();
  });
  await vi.waitFor(async () => expect(await get("/")).toBe(404));
  const { pick, mix } = seeded(3);
  const tryOne = async () => {
    const path = pick(["/", "/", "/callback?", "http://"]) + mix(PATH, 6);
    expect(await get(path), path).toBeGreaterThanOrEqual(400);
  };
  for (let i = 0; i < 20; i++) await Promise.all(Array.from({ length: 50 }, tryOne));
  expect(ended).not.toHaveBeenCalled();
  expect(await get("/callback?code=c1&state=ours")).toBe(200);
  expect(await flow).toEqual({ code: "c1", state: "ours" });
});
