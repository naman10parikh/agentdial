/** Who hears what, and how often: more rules that hold for any input. A failure prints its input. */
import { Readable } from "node:stream";
import { setImmediate as tick } from "node:timers/promises";
import { beforeAll, expect, it, vi } from "vitest";

const gateways = vi.hoisted(() => {
  process.env["HOME"] = `${process.env["TMPDIR"] ?? "/tmp"}/agentdial-people-${Date.now()}`; // never ~/.agentdial
  return [] as Array<(req: object, res: object) => Promise<void>>;
});
// No socket opens and no request leaves: the tests call each gateway's own handler, and fetch is the agent
vi.mock("node:http", () => {
  const listen = (...args: Array<() => void>) => args.at(-1)!();
  return { createServer: (handler: (typeof gateways)[number]) => (gateways.push(handler), { on() {}, listen }) };
});
vi.mock("../lib/run-log.js", () => ({ withRunLog: (_: object, run: () => unknown) => run() }));
import { cmdChannelRemove } from "../commands/channels.js";
import { handleToolCall } from "../commands/mcp-serve.js";
import { cmdServe } from "../commands/serve.js";
import { BuiltInAgent } from "../lib/built-in-agent.js";
import { normalizeMessage } from "../lib/gateway.js";

const TEXT = ["yes", "yes", "no", "да", "はい", "نعم", "👍", "-1", "0.5", "NaN", "a\nb", "&<\"'", "long ".repeat(400)];
const HIDDEN = ["anonymous", "Restricted", "", "+266696687", "+7378742833", "+2562533", "+8656696", "+86282452253"];
const BOTH = ["telegram", "email"] as const;
let outside: (body: string) => Promise<Response>;
beforeAll(async () => {
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => outside(String(init.body)));
  vi.stubEnv("AGENTDIAL_GATEWAY_TOKEN", "");
  vi.spyOn(console, "log").mockImplementation(() => {});
  for (const channel of BOTH) await handleToolCall("channel_add", { channel, credentials: { webhook_secret: "saved" } });
  await cmdServe({ port: "3141", agentUrl: "https://agent.test/", file: "no-such-identity.md" });
  await handleToolCall("gateway_start", {});
});

// The same inputs on every run, so a failure comes back
function seeded(state: number) {
  const below = (n: number) => Math.floor(((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
  return { below, pick: <T>(items: readonly T[]): T => items[below(items.length)]! };
}

/** Message n as the platform sends it: the same bytes each time. AgentMail works with `serve` only. */
async function send(m: { n: number; channel: (typeof BOTH)[number]; text: string; mcp: number }) {
  const body = m.channel === "telegram"
    ? { update_id: m.n, message: { from: { id: 7 }, chat: { id: 7 }, text: m.text } }
    : { event_type: "message.received", message: { message_id: `m${m.n}`, from: "ana@a.test", text: m.text } };
  const headers = { host: "localhost", "x-telegram-bot-api-secret-token": "saved" };
  const about = { url: `/webhook/${m.channel}`, method: "POST", headers, socket: { remoteAddress: "127.0.0.1" } };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), about);
  let [status, answer] = [0, ""];
  const [writeHead, end] = [(code: number) => (status = code), (text: string) => (answer = text)];
  await gateways[m.channel === "email" ? 0 : m.mcp]!(req, { setHeader() {}, writeHead, end });
  return { status, answer };
}

it("gives the agent each message once, however often the platform sends it", async () => {
  const [input, luck, answers] = [seeded(1), seeded(2), new Map<number, string>()];
  let answered = 0;
  outside = async () => {
    for (let wait = luck.below(6); wait > 0; wait--) await tick();
    return luck.below(12) ? Response.json({ text: `answer ${++answered}` }) : new Response("busy", { status: 503 });
  };
  const sent = Array.from({ length: 350 }, (_, n) => {
    const m = { n, channel: input.pick(BOTH), text: input.pick(TEXT), mcp: input.below(2) };
    return Array.from({ length: 1 + input.below(5) }, () => ({ m, at: n + input.below(9) }));
  }).flat().sort((a, b) => a.at - b.at); // sent again at once, while the agent works, or after its answer
  while (sent.length)
    await Promise.all(sent.splice(0, 1 + input.below(12)).map(async ({ m }) => {
      const { status, answer } = await send(m);
      if (status !== 200) return;
      expect(answer, JSON.stringify(m)).toBe(answers.get(m.n) ?? answer);
      answers.set(m.n, answer);
    }));
  expect(answered).toBe(answers.size);
});

it("refuses a removed channel from that moment on, and only that one", async () => {
  const { below, pick } = seeded(3);
  let [heard, on] = [0, { telegram: true, email: true }];
  outside = async () => (heard++, Response.json({ text: "hi" }));
  for (let n = 1000; n < 2000; n++) {
    const [step, channel, mcp] = [pick("remove add write write write write".split(" ")), pick(BOTH), below(2)];
    if (step === "remove") await cmdChannelRemove(channel);
    if (step === "add") await handleToolCall("channel_add", { channel });
    if (step !== "write") on[channel] = step === "add";
    heard = 0;
    await send({ n, channel, text: pick(TEXT), mcp });
    expect(heard, JSON.stringify({ step, channel, mcp, on })).toBe(on[channel] ? 1 : 0);
  }
});

it("sends the model only what this person said in this chat, a question first", async () => {
  const { below, pick } = seeded(4);
  const agent = new BuiltInAgent({ provider: "anthropic", apiKey: "test", systemPrompt: "test" });
  const [chats, inputs] = [[] as string[], [] as object[]]; // by the number that each text starts with
  outside = async (body) => {
    const { messages } = JSON.parse(body) as { messages: Array<{ role: string; content: string }> };
    const numbers = messages.map((m) => parseInt(m.content, 10)); // an answer is its question's number
    const last = numbers.at(-1)!;
    const before = chats.slice(0, last).lastIndexOf(chats[last]!);
    const fault = numbers.some((n) => chats[n] !== chats[last]) ? "another chat's words"
      : before >= 0 && !numbers.includes(before) ? "the last words are missing"
      : messages[0]!.role !== "user" ? "starts with an answer" : "";
    if (fault) expect.fail(`${fault}: ${JSON.stringify(messages.map((m, i) => [m.role, inputs[numbers[i]!]]))}`);
    return tick(Response.json({ content: [{ type: "text", text: String(last) }] }));
  };
  for (let n = 0, runs: Array<Promise<unknown>> = []; n < 1500; n++) {
    const [text, k] = [`${n} ${pick(TEXT).slice(0, 9)}`, below(60)];
    const [chat, channel, raw] = pick([
      ["Ana", "telegram", { message: { from: { id: 7 }, chat: { id: 7 }, text } }],
      ["Ana in a group", "telegram", { message: { from: { id: 7 }, chat: { id: -1 }, text } }],
      ["Ben in a group", "telegram", { message: { from: { id: 8 }, chat: { id: -1 }, text } }],
      ["a caller", "voice", { From: "+15550001111", CallSid: `CB${k}`, SpeechResult: text }],
      [`call ${k}`, "voice", { From: HIDDEN[k % HIDDEN.length], CallSid: `CA${k}`, SpeechResult: text }],
    ] as const);
    [chats[n], inputs[n]] = [chat, raw];
    runs.push(agent.handleMessage(normalizeMessage(raw, channel)));
    if (below(4) || n === 1499) await Promise.all(runs.splice(0)); // else the next one comes before the answer
  }
});
