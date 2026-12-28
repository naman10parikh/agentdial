#!/usr/bin/env node

/**
 * AgentDial MCP Server
 *
 * Exposes agentdial operations as MCP tools so Claude Code sessions
 * can manage agent identity, channels, and the gateway programmatically.
 *
 * Usage:
 *   claude mcp add agentdial -- npx agentdial mcp-serve
 *   OR
 *   node dist/commands/mcp-serve.js
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig, updateConfig } from "../lib/config.js";
import { parseIdentity, writeIdentity } from "../lib/identity.js";
import { extractSystemPrompt } from "../lib/built-in-agent.js";
import {
  saveCredential,
  listCredentials,
  listConfiguredChannels,
  deleteCredential,
} from "../lib/credentials.js";
import { ChannelTypeSchema } from "../adapters/types.js";
import type { ChannelType } from "../adapters/types.js";
import {
  VERSION,
  DEFAULT_IDENTITY_FILE,
  SUPPORTED_CHANNELS,
  PLANNED_CHANNELS,
  FREE_CHANNELS,
  CHANNEL_DISPLAY_NAMES,
  CHANNEL_SETUP_TIMES,
  channelNames,
  plannedChannelNote,
} from "../lib/constants.js";

// ── MCP Protocol Types (inline — no SDK dependency) ──

interface McpRequest {
  jsonrpc: "2.0";
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

interface McpResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

type ToolResult = {
  content: Array<{ type: string; text: string }>;
  isError?: true;
};

// ── Tool Definitions ──

const TOOLS = [
  {
    name: "identity_status",
    description:
      "Get the agent's current identity from IDENTITY.md — name, tagline, version, enabled channels, and gateway config.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "identity_setup",
    description:
      "Create or update the agent's IDENTITY.md file with name, tagline, and optional agent URL.",
    inputSchema: {
      type: "object" as const,
      properties: {
        name: { type: "string", description: "Agent name" },
        tagline: { type: "string", description: "Agent tagline / description" },
        agent_url: {
          type: "string",
          description: "Backend URL the gateway forwards messages to",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "channel_add",
    description:
      "Add and enable a communication channel. Optionally provide credentials as key-value pairs.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description: `Channel name: ${channelNames()}`,
        },
        credentials: {
          type: "object",
          description:
            "Credential key-value pairs (e.g. {bot_token: '...'}). Keys depend on channel.",
          additionalProperties: { type: "string" },
        },
      },
      required: ["channel"],
    },
  },
  {
    name: "channel_remove",
    description: "Disable a previously configured channel.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description: "Channel to remove / disable",
        },
      },
      required: ["channel"],
    },
  },
  {
    name: "channel_test",
    description:
      "Test a specific channel's credentials, or test all configured channels if no channel specified.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description: "Channel to test (omit to test all)",
        },
      },
    },
  },
  {
    name: "channel_list",
    description:
      "List all supported channels with their configuration status, cost, and setup time.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "gateway_start",
    description:
      "Start the agentdial gateway HTTP server on a given port, on this machine only (127.0.0.1). " +
      "Requires an agent_url to forward messages to. A webhook is refused unless its channel's secret is saved and matches. " +
      "For Twilio SMS, WhatsApp and voice, and for Vapi, run `agentdial serve` instead.",
    inputSchema: {
      type: "object" as const,
      properties: {
        port: {
          type: "number",
          description: "Port to listen on (default: 3141)",
          default: 3141,
        },
        agent_url: {
          type: "string",
          description: "Agent backend URL to forward messages to",
        },
      },
    },
  },
  {
    name: "gateway_stop",
    description: "Stop the running gateway server.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "recipe_list",
    description:
      "List all per-platform setup recipes with friction tier, cost, step count, and verification status.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "recipe_run",
    description:
      "Run a recipe for a specific channel. Executes automated steps and returns manual steps the user must complete.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description:
            "Channel to run recipe for: telegram, discord, slack, sms, whatsapp, voice, email",
        },
      },
      required: ["channel"],
    },
  },
  {
    name: "recipe_verify",
    description:
      "Verify all configured channels are working end-to-end by calling each platform's API.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description: "Verify a specific channel (omit to verify all)",
        },
      },
    },
  },
  {
    name: "auth_status",
    description:
      "Check if the user is authenticated with AgentDial. Returns session details including user ID, email, and managed accounts.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "auth_login",
    description:
      "Initiate Clerk OAuth login flow. Opens a browser for the user to authenticate. Returns session on success.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clerk_url: {
          type: "string",
          description: "Override Clerk frontend API URL (optional)",
        },
        skip_provision: {
          type: "boolean",
          description: "Skip auto-provisioning channels after login",
        },
      },
    },
  },
  {
    name: "auth_logout",
    description: "Clear stored authentication credentials.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "auth_provision",
    description:
      "Auto-provision channels for the authenticated user. Creates managed Twilio sub-accounts and AgentMail inboxes when master credentials are available.",
    inputSchema: {
      type: "object" as const,
      properties: {
        agent_name: {
          type: "string",
          description:
            "Name for the agent (used in sub-account and inbox naming)",
        },
        skip_email: { type: "boolean", description: "Skip email provisioning" },
        skip_phone: { type: "boolean", description: "Skip phone provisioning" },
      },
      required: ["agent_name"],
    },
  },
  {
    name: "send_message",
    description:
      "Format a text message for a channel and return the payload. " +
      "It does NOT deliver the message: nothing reaches the recipient, and the result says ok: false and delivered: false. " +
      "With agent_url, the text goes to that agent backend first and its reply is formatted instead. " +
      "To deliver, post the payload to the platform's own send API.",
    inputSchema: {
      type: "object" as const,
      properties: {
        channel: {
          type: "string",
          description: `Channel to format for: ${channelNames()}`,
        },
        to: {
          type: "string",
          description:
            "Recipient identifier. Format depends on channel: " +
            "Telegram chat_id (number as string), Discord channel/user ID, " +
            "Slack channel ID or user ID, E.164 phone for SMS/WhatsApp/Voice, " +
            "email address for email.",
        },
        text: {
          type: "string",
          description: "Message text to format (required).",
        },
        agent_url: {
          type: "string",
          description:
            "Override: forward the message to this agent backend URL instead of the " +
            "configured one. The backend should accept a GatewayMessage and return a " +
            "GatewayResponse. Useful when send_message is used as a relay.",
        },
      },
      required: ["channel", "to", "text"],
    },
  },
];

// ── Gateway State ──

let gatewayServer: import("node:http").Server | null = null;
let gatewayPort: number | null = null;

// ── Tool Handlers ──

/** Tools that share the saved files or the gateway: they run one at a time, in order. */
const QUEUED_TOOLS: ReadonlySet<string> = new Set([
  "identity_status",
  "identity_setup",
  "channel_add",
  "channel_remove",
  "channel_test",
  "channel_list",
  "gateway_start",
  "gateway_stop",
  "recipe_run",
  "auth_logout",
  "auth_provision",
]);
let lastQueued: Promise<unknown> = Promise.resolve();

export async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  if (!QUEUED_TOOLS.has(name)) return runTool(name, args);
  // runTool never rejects, so one failed call does not stop the next
  const run = lastQueued.then(() => runTool(name, args));
  lastQueued = run;
  return run;
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  try {
    switch (name) {
      case "identity_status":
        return await handleIdentityStatus();
      case "identity_setup":
        return await handleIdentitySetup(args);
      case "channel_add":
        return await handleChannelAdd(args);
      case "channel_remove":
        return await handleChannelRemove(args);
      case "channel_test":
        return await handleChannelTest(args);
      case "channel_list":
        return await handleChannelList();
      case "gateway_start":
        return await handleGatewayStart(args);
      case "gateway_stop":
        return handleGatewayStop();
      case "recipe_list":
        return await handleRecipeList();
      case "recipe_run":
        return await handleRecipeRun(args);
      case "recipe_verify":
        return await handleRecipeVerify(args);
      case "auth_status":
        return await handleAuthStatus();
      case "auth_login":
        return await handleAuthLogin(args);
      case "auth_logout":
        return await handleAuthLogout();
      case "auth_provision":
        return await handleAuthProvision(args);
      case "send_message":
        return await handleSendMessage(args);
      default:
        return failed(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return failed(`ERROR: ${msg}`);
  }
}

function text(content: string): ToolResult {
  return { content: [{ type: "text", text: content }] };
}

/** The same, marked as a failure: without the mark a client takes the text for a success. */
function failed(content: string): ToolResult {
  return { ...text(content), isError: true };
}

function validateChannel(raw: unknown): ChannelType {
  const result = ChannelTypeSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Unknown channel: ${String(raw)}. Supported: ${channelNames()}`,
    );
  }
  return result.data;
}

// ── identity_status ──

async function handleIdentityStatus(): Promise<ToolResult> {
  const config = await loadConfig();
  const identityPath = resolve(config.identityFile);
  const configured = await listConfiguredChannels();

  const output: Record<string, unknown> = {
    identity_file: identityPath,
    identity_exists: existsSync(identityPath),
    configured_channels: configured,
    gateway: {
      port: config.gatewayPort,
      agent_url: config.agentUrl ?? null,
      running: gatewayServer !== null,
      running_port: gatewayPort,
    },
  };

  if (existsSync(identityPath)) {
    try {
      const identity = await parseIdentity(identityPath);
      output.name = identity.name;
      output.tagline = identity.tagline ?? null;
      output.version = identity.version;
      output.agent_url = identity.agent_url ?? config.agentUrl ?? null;
      const channels = identity.channels ?? {};
      output.identity_channels = Object.entries(channels).map(([ch, cfg]) => ({
        channel: ch,
        enabled: cfg.enabled,
        handle: cfg.handle ?? null,
      }));
    } catch (err) {
      output.identity_error =
        err instanceof Error ? err.message : "Parse error";
    }
  }

  return text(JSON.stringify(output, null, 2));
}

// ── identity_setup ──

async function handleIdentitySetup(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const name = args["name"] as string;
  if (!name) throw new Error("name is required");

  const tagline = (args["tagline"] as string) ?? undefined;
  const agentUrl = (args["agent_url"] as string) ?? undefined;

  const config = await loadConfig();
  const identityPath = resolve(config.identityFile ?? DEFAULT_IDENTITY_FILE);

  // An update keeps every field the caller did not send, and the body, which is the system prompt
  const existing = existsSync(identityPath)
    ? await parseIdentity(identityPath)
    : null;
  const body = existing
    ? (await extractSystemPrompt(identityPath))
        .replace(`# ${existing.name}\n`, () => `# ${name}\n`)
        .replace(
          `> ${existing.tagline}\n`,
          () => `> ${tagline ?? existing.tagline}\n`,
        )
    : undefined;

  await writeIdentity(
    identityPath,
    {
      ...existing,
      name,
      tagline: tagline ?? existing?.tagline,
      version: existing?.version ?? "1.0.0",
      agent_url: agentUrl ?? existing?.agent_url,
    },
    body,
  );

  if (agentUrl) {
    await updateConfig({ agentUrl });
  }

  return text(
    `Identity created: ${name}${tagline ? ` — "${tagline}"` : ""}\nFile: ${identityPath}`,
  );
}

// ── channel_add ──

async function handleChannelAdd(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const channel = validateChannel(args["channel"]);
  const creds = (args["credentials"] as Record<string, string>) ?? {};
  if (
    typeof creds !== "object" ||
    Array.isArray(creds) ||
    Object.values(creds).some((value) => typeof value !== "string")
  ) {
    throw new Error(
      "credentials must be an object with text values, e.g. {bot_token: '...'}. Nothing was saved.",
    );
  }

  if (PLANNED_CHANNELS.has(channel)) {
    return text(
      `${plannedChannelNote(channel)}\nNothing was enabled and no credentials were saved.`,
    );
  }

  // Save credentials
  for (const [key, value] of Object.entries(creds)) {
    await saveCredential(channel, key, value);
  }

  // Enable channel in config
  const config = await loadConfig();
  const channels = config.channels ?? {};
  channels[channel] = { channel, enabled: true };
  await updateConfig({ channels });

  const credCount = Object.keys(creds).length;
  const isFree = FREE_CHANNELS.has(channel);

  return text(
    [
      `Channel added: ${CHANNEL_DISPLAY_NAMES[channel] ?? channel}`,
      `Status: enabled`,
      `Cost: ${isFree ? "free" : "paid API required"}`,
      `Setup time: ${CHANNEL_SETUP_TIMES[channel] ?? "unknown"}`,
      credCount > 0
        ? `Credentials saved: ${credCount} key(s)`
        : "No credentials provided — add them before connecting.",
    ].join("\n"),
  );
}

// ── channel_remove ──

async function handleChannelRemove(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const channel = validateChannel(args["channel"]);

  const config = await loadConfig();
  const channels = config.channels ?? {};

  // The gateway runs a channel with saved credentials unless it is saved as disabled
  if (!channels[channel] && (await listCredentials(channel)).length === 0) {
    return text(`Channel ${channel} is not configured.`);
  }

  channels[channel] = { ...channels[channel], channel, enabled: false };
  await updateConfig({ channels });

  return text(`Channel ${channel} disabled.`);
}

// ── channel_test ──

async function handleChannelTest(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const rawChannel = args["channel"] as string | undefined;

  if (rawChannel) {
    const channel = validateChannel(rawChannel);
    const creds = await listCredentials(channel);
    return text(
      [
        `Channel: ${CHANNEL_DISPLAY_NAMES[channel] ?? channel}`,
        `Credentials: ${creds.length > 0 ? creds.join(", ") : "none"}`,
        `Status: ${PLANNED_CHANNELS.has(channel) ? "planned, no adapter yet" : creds.length > 0 ? "credentials present" : "missing credentials"}`,
      ].join("\n"),
    );
  }

  // Test all
  const configured = await listConfiguredChannels();
  if (configured.length === 0) {
    return text("No channels configured. Use channel_add first.");
  }

  const lines: string[] = [];
  for (const ch of configured) {
    const creds = await listCredentials(ch);
    const status = creds.length > 0 ? `OK (${creds.length} keys)` : "MISSING";
    lines.push(`${CHANNEL_DISPLAY_NAMES[ch] ?? ch}: ${status}`);
  }
  return text(lines.join("\n"));
}

// ── channel_list ──

async function handleChannelList(): Promise<ToolResult> {
  const configured = await listConfiguredChannels();
  const config = await loadConfig();
  const channelConfigs = config.channels ?? {};

  const rows = SUPPORTED_CHANNELS.map((ch) => {
    const isConfigured = configured.includes(ch);
    // The gateway runs a configured channel unless it is saved as disabled
    const isEnabled = channelConfigs[ch]?.enabled ?? isConfigured;
    const isFree = FREE_CHANNELS.has(ch);
    const status = PLANNED_CHANNELS.has(ch)
      ? "planned"
      : isEnabled
        ? "enabled"
        : isConfigured
          ? "disabled"
          : "not configured";

    return {
      channel: ch,
      display_name: CHANNEL_DISPLAY_NAMES[ch] ?? ch,
      status,
      cost: isFree ? "free" : "paid",
      setup_time: CHANNEL_SETUP_TIMES[ch] ?? "unknown",
    };
  });

  return text(JSON.stringify(rows, null, 2));
}

// ── gateway_start ──

async function handleGatewayStart(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  if (gatewayServer) {
    return text(`Gateway already running on port ${String(gatewayPort)}`);
  }

  const port = (args["port"] as number) ?? 3141;
  const agentUrl = args["agent_url"] as string | undefined;

  if (agentUrl) {
    await updateConfig({ agentUrl });
  }

  const config = await loadConfig();
  const finalAgentUrl = agentUrl ?? config.agentUrl;

  if (!finalAgentUrl) {
    return text(
      "ERROR: No agent_url configured. Provide agent_url param or set it via identity_setup.",
    );
  }

  const { createServer } = await import("node:http");
  const { askOnce, normalizeMessage, routeMessage, formatResponse } =
    await import("../lib/gateway.js");
  const askAgentOnce = askOnce((msg) => routeMessage(msg, finalAgentUrl));
  const { validateWebhook, isTrustedCaller, UNTRUSTED_CALLER } =
    await import("./serve.js");
  const { GatewayMessageSchema, ChannelTypeSchema: CTS } =
    await import("../adapters/types.js");

  return new Promise((resolvePromise) => {
    const server = createServer(async (req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.url === "/health" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            // Its address can hold the agent's key: a web page must not read it
            agentUrl: isTrustedCaller(req) ? finalAgentUrl : undefined,
            port,
          }),
        );
        return;
      }

      const webhookMatch = req.url?.match(/^\/webhook\/(\w+)$/);
      if (webhookMatch && req.method === "POST") {
        const chResult = CTS.safeParse(webhookMatch[1]);
        if (!chResult.success) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Unknown channel" }));
          return;
        }
        try {
          const body = await readBody(req);
          // Read it for each request: channel_remove can run while this gateway is up
          const { channels } = await loadConfig();
          if (channels?.[chResult.data]?.enabled === false) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Channel is disabled" }));
            return;
          }
          if (await validateWebhook(chResult.data, req, body, port)) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({ error: "Forbidden: invalid webhook signature" }),
            );
            return;
          }
          const raw = JSON.parse(body) as Record<string, unknown>;
          const msg = normalizeMessage(raw, chResult.data);
          // A sticker or a group notice has no text, so there is nothing to ask the agent
          if (!msg.text.trim()) {
            // Telegram repeats an update until it gets a 2xx
            res.writeHead(chResult.data === "telegram" ? 200 : 400, {
              "Content-Type": "application/json",
            });
            res.end(JSON.stringify({ error: "Message text is required" }));
            return;
          }
          const response = await askAgentOnce(msg);
          const formatted = formatResponse(response, chResult.data);
          res.writeHead(200, { "Content-Type": "application/json" });
          // Telegram sends the reply only when the body names a method and a chat
          const chat = (
            raw["message"] as { chat?: { id?: number } } | undefined
          )?.chat;
          res.end(
            JSON.stringify(
              chResult.data === "telegram"
                ? {
                    method: "sendMessage",
                    chat_id: chat?.id ?? msg.from,
                    ...formatted.payload,
                  }
                : formatted.payload,
            ),
          );
        } catch (err) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
        return;
      }

      if (req.url === "/message" && req.method === "POST") {
        if (!isTrustedCaller(req)) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: UNTRUSTED_CALLER }));
          return;
        }
        try {
          const body = await readBody(req);
          const msg = GatewayMessageSchema.parse(JSON.parse(body) as unknown);
          const response = await routeMessage(msg, finalAgentUrl);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(response));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        }
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });

    server.listen(port, "127.0.0.1", () => {
      gatewayServer = server;
      gatewayPort = port;
      resolvePromise(
        text(
          `Gateway started on http://localhost:${String(port)}\nAgent URL: ${finalAgentUrl}\nEndpoints: POST /message, POST /webhook/:channel, GET /health`,
        ),
      );
    });

    server.on("error", (err) => {
      resolvePromise(failed(`ERROR starting gateway: ${err.message}`));
    });
  });
}

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

// ── gateway_stop ──

function handleGatewayStop(): ToolResult {
  if (!gatewayServer) {
    return text("Gateway is not running.");
  }

  gatewayServer.close();
  const port = gatewayPort;
  gatewayServer = null;
  gatewayPort = null;
  return text(`Gateway stopped (was on port ${String(port)}).`);
}

// ── auth_status ──

async function handleAuthStatus(): Promise<ToolResult> {
  const { loadAuthSession, isAuthenticated } = await import("../lib/auth.js");
  const session = await loadAuthSession();
  if (!session) {
    return text(JSON.stringify({ authenticated: false }, null, 2));
  }
  const active = await isAuthenticated();
  return text(
    JSON.stringify(
      {
        authenticated: active,
        userId: session.userId,
        email: session.email ?? null,
        name: session.name ?? null,
        expiresAt: session.expiresAt,
        expired: !active,
        managedAccounts: session.managedAccounts ?? null,
      },
      null,
      2,
    ),
  );
}

// ── auth_login ──

async function handleAuthLogin(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const { login } = await import("../lib/auth.js");
  const clerkUrl = args["clerk_url"] as string | undefined;
  const loginOpts = clerkUrl ? { clerkConfig: { frontendApi: clerkUrl } } : {};

  try {
    const session = await login(loginOpts);
    return text(
      JSON.stringify(
        {
          ok: true,
          userId: session.userId,
          email: session.email ?? null,
          name: session.name ?? null,
          expiresAt: session.expiresAt,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    return text(
      `Login failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ── auth_logout ──

async function handleAuthLogout(): Promise<ToolResult> {
  const { clearAuthSession, loadAuthSession } = await import("../lib/auth.js");
  const session = await loadAuthSession();
  if (!session) return text("Not logged in.");
  await clearAuthSession();
  return text(`Logged out ${session.name ?? session.email ?? session.userId}.`);
}

// ── auth_provision ──

async function handleAuthProvision(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const { autoProvision, loadAuthSession } = await import("../lib/auth.js");
  const session = await loadAuthSession();
  if (!session)
    return failed("ERROR: Not authenticated. Use auth_login first.");

  const agentName = (args["agent_name"] as string) ?? "Agent";
  const skipEmail = (args["skip_email"] as boolean) ?? false;
  const skipPhone = (args["skip_phone"] as boolean) ?? false;

  try {
    const result = await autoProvision({
      userName: session.name ?? session.email ?? session.userId,
      agentName,
      twilioMasterSid: process.env["TWILIO_MASTER_SID"],
      twilioMasterToken: process.env["TWILIO_MASTER_TOKEN"],
      agentMailApiKey: process.env["AGENTMAIL_API_KEY"],
      skipEmail,
      skipPhone,
    });
    return text(JSON.stringify(result, null, 2));
  } catch (err) {
    return text(
      `Provision failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// ── recipe_list ──

async function handleRecipeList(): Promise<ToolResult> {
  const { getAllRecipeStatuses } = await import("../recipes/index.js");
  const statuses = await getAllRecipeStatuses();
  return text(JSON.stringify(statuses, null, 2));
}

// ── recipe_run ──

async function handleRecipeRun(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const channel = validateChannel(args["channel"]);
  const { runRecipe } = await import("../recipes/index.js");
  const result = await runRecipe(channel);
  return text(JSON.stringify(result, null, 2));
}

// ── recipe_verify ──

async function handleRecipeVerify(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const rawChannel = args["channel"] as string | undefined;

  if (rawChannel) {
    const channel = validateChannel(rawChannel);
    const { getRecipe, verifyRecipe } = await import("../recipes/index.js");
    const recipe = getRecipe(channel);
    if (!recipe) return text(`No recipe for channel: ${channel}`);
    const result = await verifyRecipe(recipe);
    return text(JSON.stringify(result, null, 2));
  }

  const { verifyAllRecipes } = await import("../recipes/index.js");
  const results = await verifyAllRecipes();
  return text(JSON.stringify(results, null, 2));
}

// ── send_message ──

/**
 * Format an outbound message for a channel. Nothing is delivered: no adapter is
 * called, so the result always says ok: false and delivered: false.
 *
 * When agent_url is provided the message is first routed through the agent
 * backend (like an inbound message would be) and the reply is formatted. When
 * agent_url is omitted the text itself is formatted.
 */
async function handleSendMessage(
  args: Record<string, unknown>,
): Promise<ToolResult> {
  const channel = validateChannel(args["channel"]);
  const to = args["to"] as string | undefined;
  const text_ = args["text"] as string | undefined;
  const agentUrl = args["agent_url"] as string | undefined;

  if (!to) throw new Error("'to' (recipient identifier) is required");
  if (!text_) throw new Error("'text' is required");

  // Build a synthetic GatewayMessage representing the outbound intent.
  const { normalizeMessage, routeMessage, formatResponse } =
    await import("../lib/gateway.js");

  const raw: Record<string, unknown> = {
    text: text_,
    from: "mcp-caller",
    to,
    timestamp: Date.now(),
  };
  const msg = normalizeMessage(raw, channel);

  // If an agent_url is provided, route through the agent backend first.
  if (agentUrl) {
    const config = await loadConfig();
    const finalUrl = agentUrl ?? config.agentUrl;
    if (!finalUrl) {
      return text(
        "ERROR: agent_url not configured. Provide agent_url param or set it via identity_setup.",
      );
    }
    const agentResponse = await routeMessage(msg, finalUrl);
    const formatted = formatResponse(agentResponse, channel);
    return text(
      JSON.stringify(
        {
          ok: false,
          delivered: false,
          channel,
          to,
          dispatched_via: "agent_backend",
          agent_url: finalUrl,
          agent_response: agentResponse,
          formatted_payload: formatted.payload,
          note:
            "Not delivered. The agent backend replied; to deliver its reply, POST " +
            "formatted_payload to the platform's send API.",
        },
        null,
        2,
      ),
    );
  }

  // No agent backend: return the channel-formatted payload, undelivered, so
  // the caller (or the gateway HTTP layer) can forward it to the platform.
  const directMsg = { text: text_ };
  const formatted = formatResponse(directMsg, channel);

  return text(
    JSON.stringify(
      {
        ok: false,
        delivered: false,
        channel,
        to,
        dispatched_via: "none",
        payload: formatted.payload,
        note:
          "Not delivered. The payload is channel-formatted. To deliver it, POST to the " +
          "platform's send API with the configured credentials.",
      },
      null,
      2,
    ),
  );
}

// ── MCP stdio Transport ──

let buffer = "";

process.stdin.setEncoding("utf-8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;

  const lines = buffer.split("\n");
  buffer = lines.pop() ?? "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      const request = JSON.parse(trimmed) as McpRequest | null;
      void handleRequest(request).then((response) => {
        if (response) {
          process.stdout.write(JSON.stringify(response) + "\n");
        }
      });
    } catch {
      const error = { code: -32700, message: "Parse error" };
      process.stdout.write(
        JSON.stringify({ jsonrpc: "2.0", id: null, error }) + "\n",
      );
    }
  }
});

async function handleRequest(
  request: McpRequest | null,
): Promise<McpResponse | null> {
  // null, a number or a list is JSON but not a request, and reading null stopped the server
  if (typeof request?.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: request?.id ?? null,
      error: { code: -32600, message: "Invalid request" },
    };
  }
  // A notification, such as notifications/cancelled, gets no answer
  if (request.id === undefined) return null;
  switch (request.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "agentdial", version: VERSION },
        },
      };

    case "notifications/initialized":
      return null;

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: { tools: TOOLS },
      };

    case "tools/call": {
      const params = (request.params ?? {}) as {
        name: string;
        arguments?: Record<string, unknown>;
      };
      if (!TOOLS.some((tool) => tool.name === params.name)) {
        const message = `Unknown tool: ${JSON.stringify(params.name)}`;
        return {
          jsonrpc: "2.0",
          id: request.id,
          error: { code: -32602, message },
        };
      }
      const toolResult = await handleToolCall(
        params.name,
        params.arguments ?? {},
      );
      return {
        jsonrpc: "2.0",
        id: request.id,
        result: toolResult,
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id: request.id, result: {} };

    default:
      return {
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: `Unknown method: ${request.method}` },
      };
  }
}

// ── Public Export (for CLI) ──

export async function cmdMcpServe(): Promise<void> {
  // Server is started by stdin listener above. This function is the CLI entry
  // point — it just needs to exist so the import works. The stdin handler
  // activates as soon as the module loads.
  process.stderr.write(
    `[agentdial-mcp] Server started. ${String(TOOLS.length)} tools available.\n`,
  );
}
