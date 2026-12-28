import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { loadConfig, updateConfig } from "../lib/config.js";
import { parseIdentity } from "../lib/identity.js";
import {
  askOnce,
  normalizeMessage,
  routeMessage,
  formatResponse,
} from "../lib/gateway.js";
import {
  BuiltInAgent,
  loadAgentConfig,
  extractSystemPrompt,
} from "../lib/built-in-agent.js";
import { startTunnel } from "../lib/tunnel.js";
import { escapeXml } from "../lib/twilio.js";
import { banner, heading, success, error, info, warn } from "../lib/ui.js";
import { DEFAULT_IDENTITY_FILE } from "../lib/constants.js";
import { GatewayMessageSchema, ChannelTypeSchema } from "../adapters/types.js";
import {
  getCredential,
  listConfiguredChannels,
  saveCredential,
} from "../lib/credentials.js";
import {
  validateTwilioSignature,
  validateSlackSignature,
  validateTelegramSecret,
  validateSharedSecret,
  validateSvixSignature,
} from "../lib/webhook-validation.js";
import type {
  ChannelType,
  GatewayMessage,
  GatewayResponse,
} from "../adapters/types.js";

/** Channels that use WebSocket connections (not HTTP webhooks). */
const WEBSOCKET_CHANNELS: ReadonlySet<ChannelType> = new Set([
  "discord",
  "slack",
]);

export async function cmdServe(opts: {
  port: string;
  agentUrl?: string;
  file?: string;
  tunnel?: boolean;
}): Promise<void> {
  banner();
  heading("Starting Gateway Server");

  const port = parseInt(opts.port, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    error(`Invalid port: ${opts.port}`);
    return;
  }

  const config = await loadConfig();
  const identityPath = resolve(
    opts.file ?? config.identityFile ?? DEFAULT_IDENTITY_FILE,
  );

  // Load identity for display
  if (existsSync(identityPath)) {
    try {
      const identity = await parseIdentity(identityPath);
      success(`Identity loaded: ${identity.name}`);
    } catch {
      warn("Could not parse IDENTITY.md — running without identity context.");
    }
  }

  // ── Resolve agent backend ──
  let agentUrl = opts.agentUrl ?? config.agentUrl;
  let builtInAgent: BuiltInAgent | null = null;

  if (!agentUrl) {
    // No agent URL — try built-in agent
    const agentConfig = await loadAgentConfig();
    const envKey =
      process.env["ANTHROPIC_API_KEY"] ?? process.env["OPENAI_API_KEY"];
    const envProvider = process.env["ANTHROPIC_API_KEY"]
      ? "anthropic"
      : "openai";

    if (agentConfig) {
      const systemPrompt = await extractSystemPrompt(identityPath);
      builtInAgent = new BuiltInAgent({
        ...agentConfig,
        systemPrompt,
      });
      success(
        `Built-in agent active (${agentConfig.provider}, ${agentConfig.model ?? "default"})`,
      );
    } else if (envKey) {
      const systemPrompt = await extractSystemPrompt(identityPath);
      builtInAgent = new BuiltInAgent({
        provider: envProvider as "anthropic" | "openai",
        apiKey: envKey,
        systemPrompt,
      });
      success(`Built-in agent active (${envProvider}, from env)`);
    } else {
      error(
        "No agent backend configured.\n" +
          "  Run: agentdial setup           (interactive wizard)\n" +
          "  Or:  agentdial serve --agent-url <url>\n" +
          "  Or:  export ANTHROPIC_API_KEY=sk-...",
      );
      return;
    }
  } else {
    if (opts.agentUrl) {
      await updateConfig({ agentUrl: opts.agentUrl });
    }
  }

  // ── Tunnel (optional) ──
  let tunnelUrl: string | null = null;
  let closeTunnel: (() => void) | null = null;
  if (opts.tunnel) {
    info("Starting tunnel...");
    try {
      const tunnel = await startTunnel(port);
      tunnelUrl = tunnel.url;
      closeTunnel = tunnel.close;
      success(`Tunnel active: ${tunnelUrl}`);
      // Clean up tunnel on process exit
      process.on("SIGINT", () => {
        tunnel.close();
        process.exit(0);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      error(`Tunnel failed: ${msg}`);
      warn("Continuing without tunnel. Webhooks need a public URL.");
    }
  }

  const displayUrl = tunnelUrl ?? `http://localhost:${String(port)}`;
  // Twilio cannot reach localhost. With no action it posts back to the address it just called
  const voiceActionUrl = tunnelUrl ? `${tunnelUrl}/webhook/voice` : "";

  // ── Handler to get a response for a GatewayMessage ──
  async function getResponse(
    msg: import("../adapters/types.js").GatewayMessage,
  ): Promise<GatewayResponse> {
    if (builtInAgent) {
      return builtInAgent.handleMessage(msg);
    }
    return routeMessage(msg, agentUrl!);
  }
  const getResponseOnce = askOnce(getResponse);

  /** `channels remove` keeps the credentials and turns the channel off, also while the gateway runs */
  async function isDisabled(channel: ChannelType): Promise<boolean> {
    const { channels } = await loadConfig();
    return channels?.[channel]?.enabled === false;
  }

  // ── HTTP Server ──
  const server = createServer(async (req, res) => {
    // CORS headers
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    // Health check
    if (req.url === "/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          mode: builtInAgent ? "built-in" : "proxy",
          // Its address can hold the agent's key, and anyone can ask: only the owner sees it
          agentUrl: isTrustedCaller(req, Boolean(opts.tunnel))
            ? (agentUrl ?? null)
            : undefined,
          tunnel: tunnelUrl ?? null,
        }),
      );
      return;
    }

    // Webhook endpoint: POST /webhook/:channel
    const webhookMatch = req.url?.match(/^\/webhook\/(\w+)$/);

    if (webhookMatch && req.method === "POST") {
      const channelResult = ChannelTypeSchema.safeParse(webhookMatch[1]);
      if (!channelResult.success) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unknown channel" }));
        return;
      }

      const channel: ChannelType = channelResult.data;

      try {
        if (await isDisabled(channel)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Channel is disabled" }));
          return;
        }
        const rawBody = await readBody(req);

        // Parse body based on content-type (Twilio sends form-encoded, not JSON)
        const contentType = req.headers["content-type"] ?? "";
        const isFormEncoded = contentType.includes(
          "application/x-www-form-urlencoded",
        );

        // Every webhook is checked, whichever provider sent it
        const rejected = await validateWebhook(
          channel,
          req,
          rawBody,
          port,
          Boolean(opts.tunnel),
        );
        if (rejected) {
          warn(
            `${channel}: webhook rejected. Its secret is not saved or does not match.`,
          );
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: "Forbidden: invalid webhook signature",
            }),
          );
          return;
        }
        const raw: Record<string, unknown> = isFormEncoded
          ? parseFormParams(rawBody)
          : (JSON.parse(rawBody) as Record<string, unknown>);

        // Voice channel — detect VAPI (JSON) vs Twilio (form-encoded TwiML)
        if (channel === "voice") {
          const isVapi =
            !isFormEncoded &&
            typeof raw["message"] === "object" &&
            raw["message"] !== null &&
            "type" in (raw["message"] as Record<string, unknown>);

          if (isVapi) {
            const vapiPayload =
              raw as unknown as import("../adapters/voice-vapi.js").VapiWebhookPayload;
            const { VapiVoiceAdapter } =
              await import("../adapters/voice-vapi.js");
            const vapiAdapter = new VapiVoiceAdapter();
            vapiAdapter.onMessage(async (m) => getResponse(m));
            const vapiResponse = await vapiAdapter.handleWebhook(vapiPayload);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(vapiResponse ?? { ok: true }));
            return;
          }

          // Twilio voice — form-encoded, expects TwiML XML
          const msg = normalizeMessage(raw, channel);
          const hasSpeech = Boolean(raw["SpeechResult"] || raw["Digits"]);

          if (!hasSpeech) {
            const greeting =
              "Hello! I'm your AI agent. How can I help you today?";
            const twiml = buildVoiceTwiml(voiceActionUrl, greeting);
            res.writeHead(200, { "Content-Type": "text/xml" });
            res.end(twiml);
            return;
          }

          const response = await getResponse(msg);
          const twiml = buildVoiceTwiml(voiceActionUrl, response.text);
          res.writeHead(200, { "Content-Type": "text/xml" });
          res.end(twiml);
          return;
        }

        // Email channel — detect AgentMail webhook ("event_type", or "event" + "inbox_id")
        if (
          channel === "email" &&
          (typeof raw["event_type"] === "string" ||
            (typeof raw["event"] === "string" &&
              typeof raw["inbox_id"] === "string"))
        ) {
          const amPayload =
            raw as import("../adapters/email-agentmail.js").AgentMailWebhookPayload;
          const { AgentMailAdapter } =
            await import("../adapters/email-agentmail.js");
          const amAdapter = new AgentMailAdapter();
          amAdapter.onMessage(getResponseOnce);
          const amResponse = await amAdapter.handleWebhook(amPayload);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(amResponse ?? { ok: true }));
          return;
        }

        const msg = normalizeMessage(raw, channel);

        // Telegram sends an update again until it gets a 2xx: accept one that has no text
        if (
          channel === "telegram" &&
          raw["update_id"] !== undefined &&
          msg.text.trim() === ""
        ) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        // Reject empty messages before hitting the API
        if (!msg.text || msg.text.trim() === "") {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Message text is required" }));
          return;
        }

        const answer = await getResponseOnce(msg);
        const response = { ...answer, text: clipReply(answer.text, channel) };
        const formatted = formatResponse(response, channel);

        // Telegram webhook responses need method + chat_id to send reply
        if (channel === "telegram") {
          // In a group the chat is not the sender: answer where the message was written
          const update = raw["message"] as
            | { chat?: { id?: number } }
            | undefined;
          const payload = {
            method: "sendMessage",
            chat_id: update?.chat?.id ?? msg.from,
            ...formatted.payload,
            // Telegram refuses the whole message when a mark is never closed: send it as plain text
            ...(isTelegramMarkdown(response.text)
              ? {}
              : { parse_mode: undefined }),
          };
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(payload));
        } else if (channel === "sms" || channel === "whatsapp") {
          // Twilio expects TwiML XML responses for SMS and WhatsApp
          const escaped = escapeXml(String(formatted.payload.text));
          const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escaped}</Message></Response>`;
          res.writeHead(200, { "Content-Type": "text/xml" });
          res.end(twiml);
        } else {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(formatted.payload));
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const status = errMsg === "Payload Too Large" ? 413 : 500;
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: errMsg }));
      }
      return;
    }

    // Gateway endpoint: POST /message
    if (req.url === "/message" && req.method === "POST") {
      if (!isTrustedCaller(req, Boolean(opts.tunnel))) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: UNTRUSTED_CALLER }));
        return;
      }
      try {
        const body = await readBody(req);
        const raw = JSON.parse(body) as Record<string, unknown>;

        // Accept both strict GatewayMessage and lenient { channel, text } shorthand
        const strict = GatewayMessageSchema.safeParse(raw);
        let msg: GatewayMessage;
        if (strict.success) {
          msg = strict.data;
        } else {
          // Require at minimum: text + channel
          const text =
            (raw.text as string) ??
            (raw.message as string) ??
            (raw.content as string);
          if (!text) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                error:
                  'Missing required field "text". Send: { "channel": "web", "text": "Hello" }',
              }),
            );
            return;
          }
          const channelResult = ChannelTypeSchema.safeParse(
            raw.channel ?? "web",
          );
          msg = {
            id: String(raw.id ?? randomUUID()),
            channel: channelResult.success ? channelResult.data : "web",
            from: String(raw.from ?? raw.senderId ?? raw.userId ?? "anonymous"),
            text: String(text),
            timestamp: Number(raw.timestamp) || Date.now(),
          };
        }

        const response = await getResponse(msg);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(response));
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const status = errMsg === "Payload Too Large" ? 413 : 400;
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: errMsg }));
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  // The port may be taken: do not leave the tunnel open to whatever holds it
  server.on("error", (err: NodeJS.ErrnoException) => {
    error(
      err.code === "EADDRINUSE"
        ? `Port ${String(port)} is already in use. Stop the other gateway, or pick a port with -p.`
        : `Gateway failed: ${err.message}`,
    );
    closeTunnel?.();
    process.exit(1);
  });

  server.listen(port, () => {
    success(`Gateway running on ${displayUrl}`);
    if (builtInAgent) {
      info("Mode: Built-in agent (no external backend needed)");
    } else {
      info(`Mode: Proxy to ${agentUrl!}`);
    }
    if (tunnelUrl) {
      info(`Public URL: ${tunnelUrl}`);
    }
    info("Endpoints:");
    info("  POST /message          — Send a normalized GatewayMessage");
    info("  POST /webhook/:channel — Channel-specific webhook");
    info("  GET  /health           — Health check");
    if (opts.tunnel && !process.env["AGENTDIAL_GATEWAY_TOKEN"]) {
      warn(
        "POST /message is closed with --tunnel until AGENTDIAL_GATEWAY_TOKEN is set.",
      );
    }

    // Auto-connect WebSocket-based adapters (Discord, Slack)
    void connectWebSocketAdapters(async (msg) => {
      if (await isDisabled(msg.channel)) throw new Error("Channel is disabled");
      return getResponse(msg);
    });

    // Auto-register webhooks for configured channels
    if (tunnelUrl) {
      void autoRegisterWebhooks(tunnelUrl);
    }
  });
}

/**
 * Connect WebSocket-based channel adapters that have saved credentials.
 * These run alongside the HTTP webhook server.
 */
async function connectWebSocketAdapters(
  getResponse: (msg: GatewayMessage) => Promise<GatewayResponse>,
): Promise<void> {
  const configured = await listConfiguredChannels();
  const { channels } = await loadConfig();
  const wsChannels = configured.filter(
    (ch) => WEBSOCKET_CHANNELS.has(ch) && channels?.[ch]?.enabled !== false,
  );

  for (const channel of wsChannels) {
    try {
      if (channel === "discord") {
        const token = await getCredential("discord", "bot_token");
        if (!token) continue;

        const { DiscordAdapter } = await import("../adapters/discord.js");
        const adapter = new DiscordAdapter();
        adapter.onMessage(async (msg) => getResponse(msg));
        await adapter.setup({
          channel: "discord",
          enabled: true,
          credentials: { bot_token: token },
        });
        await adapter.connect();
        const status = await adapter.status();
        if (status.connected) {
          success("Discord bot connected (WebSocket)");
        }
      }

      if (channel === "slack") {
        const botToken = await getCredential("slack", "bot_token");
        const appToken = await getCredential("slack", "app_token");
        if (!botToken || !appToken) {
          warn(
            "Slack: need both bot_token (xoxb-) and app_token (xapp-) for Socket Mode",
          );
          continue;
        }

        const { SlackAdapter } = await import("../adapters/slack.js");
        const adapter = new SlackAdapter();
        adapter.onMessage(async (msg) => getResponse(msg));
        await adapter.setup({
          channel: "slack",
          enabled: true,
          credentials: { bot_token: botToken, app_token: appToken },
        });
        await adapter.connect();
        const status = await adapter.status();
        if (status.connected) {
          success("Slack bot connected (Socket Mode)");
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warn(`${channel}: ${msg}`);
    }
  }
}

/** True when every Markdown mark in the text is closed or escaped, so Telegram can parse it. */
function isTelegramMarkdown(text: string): boolean {
  const rest = text.replace(
    /\\[_*`[]|```[\s\S]*?```|`(?!``)[^`]*`|_[^_]*_|\*[^*]*\*|\[[^\]]*\](?:\([^)]*\))?/g,
    "",
  );
  return !/[_*`[]/.test(rest);
}

const MAX_BODY_BYTES = 1_048_576; // 1 MB

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Payload Too Large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

/** Twilio channels share the same auth token credential key. */
const TWILIO_CHANNELS: ReadonlySet<ChannelType> = new Set([
  "sms",
  "whatsapp",
  "voice",
]);

/**
 * Parse a URL-encoded form body into a flat Record (Twilio sends form-encoded).
 * Falls back to JSON body keys if the body is JSON.
 */
function parseFormParams(body: string): Record<string, string> {
  try {
    // Try URL-encoded first (Twilio's default format)
    const params: Record<string, string> = {};
    // A form body writes a space as "+"; a real plus sign arrives as %2B
    for (const pair of body.replace(/\+/g, " ").split("&")) {
      const idx = pair.indexOf("=");
      if (idx === -1) continue;
      const key = decodeURIComponent(pair.slice(0, idx));
      const val = decodeURIComponent(pair.slice(idx + 1));
      params[key] = val;
    }
    if (Object.keys(params).length > 0) return params;
  } catch {
    // fall through
  }

  // Fallback: JSON body with string values
  try {
    const obj = JSON.parse(body) as Record<string, unknown>;
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === "string") params[k] = v;
    }
    return params;
  } catch {
    return {};
  }
}

export const UNTRUSTED_CALLER =
  "Unauthorized: set AGENTDIAL_GATEWAY_TOKEN for the gateway and send it as 'Authorization: Bearer <token>'";

const LOOPBACK_ADDRESSES: ReadonlySet<string> = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
]);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
]);

/**
 * Sign-in for requests that carry no platform signature. With AGENTDIAL_GATEWAY_TOKEN
 * set, the caller must send it as a bearer token. Without it, only a direct call from
 * this machine passes: not one through a tunnel or proxy, and not one from a web page.
 */
export function isTrustedCaller(
  req: import("node:http").IncomingMessage,
  tunnel = false,
): boolean {
  const headers = req.headers;
  const token = process.env["AGENTDIAL_GATEWAY_TOKEN"];
  if (token) {
    const auth = headers.authorization ?? "";
    return (
      auth.startsWith("Bearer ") && validateSharedSecret(token, auth.slice(7))
    );
  }

  if (tunnel) return false;
  if (
    headers.origin ||
    headers["forwarded"] ||
    headers["x-forwarded-for"] ||
    headers["x-forwarded-host"] ||
    headers["cf-connecting-ip"]
  ) {
    return false;
  }
  const host = (headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
  return (
    LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? "") &&
    LOOPBACK_HOSTS.has(host)
  );
}

/**
 * Validate an incoming webhook. Returns true if the request should be REJECTED.
 * A signed channel with no saved secret is rejected. A request with no platform
 * signature to check must come from a trusted caller.
 */
export async function validateWebhook(
  channel: ChannelType,
  req: import("node:http").IncomingMessage,
  rawBody: string,
  port: number,
  tunnel = false,
): Promise<boolean> {
  const headers = req.headers;

  // Vapi sends JSON to the voice webhook; Twilio always sends a form
  if (
    channel === "voice" &&
    !(headers["content-type"] ?? "").includes(
      "application/x-www-form-urlencoded",
    )
  ) {
    const sent = headers["x-vapi-secret"];
    if (typeof sent !== "string" || !sent) return !isTrustedCaller(req, tunnel);
    const secret = await getCredential("voice", "vapi_webhook_secret");
    return !secret || !validateSharedSecret(secret, sent);
  }

  // AgentMail signs its webhooks with Svix
  if (channel === "email" && headers["svix-signature"]) {
    const secret = await getCredential("email", "agentmail_webhook_secret");
    return (
      !secret ||
      !validateSvixSignature(
        secret,
        String(headers["svix-id"] ?? ""),
        String(headers["svix-timestamp"] ?? ""),
        rawBody,
        String(headers["svix-signature"]),
      )
    );
  }

  // Twilio (SMS, WhatsApp, Voice)
  if (TWILIO_CHANNELS.has(channel)) {
    // SMS setup also points the number's voice webhook here, on the same account,
    // and the WhatsApp adapter reuses the SMS credentials when it has none of its own
    const authToken =
      (await getCredential(channel, "auth_token")) ??
      (channel === "voice" || channel === "whatsapp"
        ? await getCredential("sms", "auth_token")
        : undefined);
    if (!authToken) return true;

    const sig = headers["x-twilio-signature"];
    if (typeof sig !== "string") return true;

    const proto =
      (headers["x-forwarded-proto"] as string | undefined) ?? "http";
    const host =
      (headers["x-forwarded-host"] as string | undefined) ??
      headers["host"] ??
      `localhost:${String(port)}`;
    const webhookUrl = `${proto}://${host}${req.url ?? ""}`;

    const params = parseFormParams(rawBody);
    return !validateTwilioSignature(authToken, webhookUrl, params, sig);
  }

  // Slack
  if (channel === "slack") {
    const signingSecret = await getCredential("slack", "signing_secret");
    if (!signingSecret) return true;

    const sig = headers["x-slack-signature"];
    const ts = headers["x-slack-request-timestamp"];
    if (typeof sig !== "string" || typeof ts !== "string") return true;

    return !validateSlackSignature(signingSecret, ts, rawBody, sig);
  }

  // Telegram
  if (channel === "telegram") {
    const secret = await getCredential("telegram", "webhook_secret");
    if (!secret) return true;

    const headerSecret = headers["x-telegram-bot-api-secret-token"];
    if (typeof headerSecret !== "string") return true;

    return !validateTelegramSecret(secret, headerSecret);
  }

  // No platform signature exists for this request
  return !isTrustedCaller(req, tunnel);
}

/** The longest reply each platform takes. It refuses a longer one whole. */
const MAX_REPLY_CHARS: Partial<Record<ChannelType, number>> = {
  telegram: 4096,
  sms: 1599,
  whatsapp: 1599,
};

/** Cut a reply to the platform's limit, without splitting an emoji in half. */
function clipReply(text: string, channel: ChannelType): string {
  const max = MAX_REPLY_CHARS[channel];
  if (!max || text.length <= max) return text;
  warn(
    `${channel}: a reply of ${String(text.length)} characters was cut to ${String(max)}, the platform's limit.`,
  );
  return text.slice(0, max - 3).replace(/[\uD800-\uDBFF]$/, "") + "...";
}

/**
 * Build TwiML that speaks a response and gathers the next speech input.
 * This creates a conversational loop — after speaking, Twilio listens
 * for more speech and POSTs back to the webhook URL.
 */
function buildVoiceTwiml(webhookUrl: string, sayText: string): string {
  const action = webhookUrl ? ` action="${escapeXml(webhookUrl)}"` : "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<Response>",
    `  <Gather input="speech" speechTimeout="auto"${action} method="POST">`,
    `    <Say voice="Polly.Joanna">${escapeXml(sayText)}</Say>`,
    "  </Gather>",
    '  <Say voice="Polly.Joanna">I didn\'t hear anything. Goodbye.</Say>',
    "</Response>",
  ].join("\n");
}

/**
 * Auto-register webhooks with all configured channels after tunnel starts.
 */
async function autoRegisterWebhooks(tunnelUrl: string): Promise<void> {
  const configured = await listConfiguredChannels();

  for (const channel of configured) {
    try {
      // Telegram: register webhook via Bot API
      if (channel === "telegram") {
        // A disabled channel is refused above, so do not point its bot here
        const { channels } = await loadConfig();
        if (channels?.telegram?.enabled === false) continue;
        const token = await getCredential("telegram", "bot_token");
        if (!token) continue;
        const webhookUrl = `${tunnelUrl}/webhook/telegram`;
        // Telegram sends this secret back with every update, so serve can check it
        let secret = await getCredential("telegram", "webhook_secret");
        if (!secret) {
          secret = randomBytes(32).toString("hex");
          await saveCredential("telegram", "webhook_secret", secret);
        }
        const res = await fetch(
          `https://api.telegram.org/bot${token}/setWebhook?url=${encodeURIComponent(webhookUrl)}&secret_token=${encodeURIComponent(secret)}`,
        );
        const data = (await res.json()) as {
          ok: boolean;
          description?: string;
        };
        if (data.ok) {
          success(`Telegram webhook registered: ${webhookUrl}`);
        } else {
          warn(`Telegram webhook failed: ${data.description ?? "unknown"}`);
        }
      }

      // Twilio: configure webhooks on the phone number. `voice setup` saves only voice credentials
      if (channel === "sms" || channel === "voice") {
        // A disabled channel is refused above, so leave its webhook as it is
        const { channels } = await loadConfig();
        if (channels?.[channel]?.enabled === false) continue;
        const sid = await getCredential(channel, "account_sid");
        const token = await getCredential(channel, "auth_token");
        const phone = await getCredential(channel, "phone_number");
        if (!sid || !token || !phone) continue;
        // With Vapi the number may point to Vapi, which then calls this gateway
        if (
          channel === "voice" &&
          (await getCredential("voice", "voice_provider")) === "vapi"
        ) {
          info("Voice: the provider is Vapi, so Twilio's webhook is not changed");
          continue;
        }
        // Find the phone number SID
        const auth = Buffer.from(`${sid}:${token}`).toString("base64");
        const listRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phone)}`,
          { headers: { Authorization: `Basic ${auth}` } },
        );
        const listData = (await listRes.json()) as {
          incoming_phone_numbers?: Array<{ sid: string }>;
        };
        const numberSid = listData.incoming_phone_numbers?.[0]?.sid;
        if (!numberSid) {
          warn(
            `${channel}: could not find phone number SID for webhook registration`,
          );
          continue;
        }
        const urls = new URLSearchParams();
        if (channel === "sms") urls.set("SmsUrl", `${tunnelUrl}/webhook/sms`);
        if (channels?.voice?.enabled !== false) {
          urls.set("VoiceUrl", `${tunnelUrl}/webhook/voice`);
        }
        const updateRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${sid}/IncomingPhoneNumbers/${numberSid}.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: urls.toString(),
          },
        );
        if (updateRes.ok) {
          const names = [
            urls.has("SmsUrl") ? "SMS" : "",
            urls.has("VoiceUrl") ? "Voice" : "",
          ].filter(Boolean);
          success(
            `Twilio webhooks registered: ${names.join(" + ")} → ${tunnelUrl}`,
          );
        } else {
          warn(`Twilio webhook update failed: ${updateRes.statusText}`);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warn(`Auto-webhook (${channel}): ${msg}`);
    }
  }
}
