import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import chalk from "chalk";
import { ChannelTypeSchema } from "../adapters/types.js";
import type { ChannelAdapter, ChannelType } from "../adapters/types.js";
import {
  listCredentials,
  listConfiguredChannels,
  getCredential,
} from "../lib/credentials.js";
import { loadConfig, updateConfig } from "../lib/config.js";
import {
  hasAdapter,
  getAdapter,
  getAlternateAdapter,
} from "../adapters/index.js";
import { success, error, info, warn, heading, table } from "../lib/ui.js";
import {
  SUPPORTED_CHANNELS,
  PLANNED_CHANNELS,
  FREE_CHANNELS,
  CHANNEL_DISPLAY_NAMES,
  CHANNEL_SETUP_TIMES,
  channelNames,
  plannedChannelNote,
} from "../lib/constants.js";
import {
  setupTelegram,
  setupDiscord,
  setupSlack,
  setupTwilio,
  setupEmail,
} from "./channel-flows.js";

// ── Helpers ──

function validateChannel(channel: string): ChannelType {
  const result = ChannelTypeSchema.safeParse(channel);
  if (!result.success) {
    error(`Unknown channel: ${channel}`);
    info(`Supported: ${channelNames()}`);
    process.exit(1);
  }
  return result.data;
}

/** The adapter the saved credentials belong to: email with only an AgentMail key is not SendGrid. */
function adapterFor(channel: ChannelType, creds: string[]): ChannelAdapter {
  const isAgentMail =
    channel === "email" &&
    creds.includes("agentmail_api_key") &&
    !creds.includes("api_key") &&
    !creds.includes("apiKey");
  return (
    (isAgentMail ? getAlternateAdapter(channel, "agentmail") : undefined) ??
    getAdapter(channel)
  );
}

// ── Commands ──

export async function cmdChannelAdd(rawChannel: string): Promise<void> {
  const channel = validateChannel(rawChannel);
  heading(`Add Channel: ${CHANNEL_DISPLAY_NAMES[channel] ?? channel}`);

  if (PLANNED_CHANNELS.has(channel)) {
    warn(plannedChannelNote(channel));
    info("Nothing was enabled.");
    return;
  }

  const isFree = FREE_CHANNELS.has(channel);
  info(`Setup time: ${CHANNEL_SETUP_TIMES[channel] ?? "unknown"}`);
  info(
    `Cost: ${isFree ? chalk.green("Free") : chalk.yellow("Requires paid API")}`,
  );
  console.log("");

  const rl = createInterface({ input: stdin, output: stdout });
  let added = false;

  try {
    switch (channel) {
      case "telegram":
        added = await setupTelegram(rl);
        break;
      case "discord":
        added = await setupDiscord(rl);
        break;
      case "slack":
        added = await setupSlack(rl);
        break;
      case "sms":
      case "whatsapp":
      case "voice":
        added = await setupTwilio(rl, channel);
        break;
      case "email":
        added = await setupEmail(rl);
        break;
    }
  } finally {
    rl.close();
  }

  if (added) {
    const config = await loadConfig();
    const channels = config.channels ?? {};
    channels[channel] = { channel, enabled: true };
    await updateConfig({ channels });
    console.log("");
    success(`${CHANNEL_DISPLAY_NAMES[channel] ?? channel} is live.`);
    info("Test it: agentdial channels test " + channel);
    info("Start gateway: agentdial serve");
  }
}

export async function cmdChannelRemove(rawChannel: string): Promise<void> {
  const channel = validateChannel(rawChannel);
  const config = await loadConfig();
  const channels = config.channels ?? {};

  // Serve runs a channel with saved credentials unless it is saved as disabled
  if (!channels[channel] && (await listCredentials(channel)).length === 0) {
    warn(`Channel ${channel} is not configured.`);
    return;
  }

  channels[channel] = { ...channels[channel], channel, enabled: false };
  await updateConfig({ channels });
  success(`Channel ${channel} disabled.`);
}

export async function cmdChannelList(): Promise<void> {
  heading("Configured Channels");

  const configured = await listConfiguredChannels();
  const config = await loadConfig();
  const channelConfigs = config.channels ?? {};

  const rows = SUPPORTED_CHANNELS.map((ch) => {
    const isConfigured = configured.includes(ch);
    // Serve runs a configured channel unless it is saved as disabled
    const isEnabled = channelConfigs[ch]?.enabled ?? isConfigured;
    const isFree = FREE_CHANNELS.has(ch);

    return {
      Channel: CHANNEL_DISPLAY_NAMES[ch] ?? ch,
      Status: PLANNED_CHANNELS.has(ch)
        ? chalk.dim("planned")
        : isEnabled
          ? chalk.green("enabled")
          : isConfigured
            ? chalk.yellow("disabled")
            : chalk.dim("not configured"),
      Cost: isFree ? chalk.green("free") : chalk.dim("paid"),
      Setup: CHANNEL_SETUP_TIMES[ch] ?? "--",
    };
  });

  table(["Channel", "Status", "Cost", "Setup"], rows);
}

export async function cmdChannelTest(rawChannel?: string): Promise<void> {
  if (rawChannel) {
    const channel = validateChannel(rawChannel);
    heading(`Testing: ${CHANNEL_DISPLAY_NAMES[channel] ?? channel}`);

    if (PLANNED_CHANNELS.has(channel)) {
      warn(plannedChannelNote(channel));
      return;
    }

    const creds = await listCredentials(channel);
    if (creds.length === 0) {
      error("No credentials configured. Run `agentdial channels add` first.");
      process.exitCode = 1;
      return;
    }

    if (!hasAdapter(channel)) {
      warn(`No adapter for ${channel}. Credentials found: ${creds.join(", ")}`);
      return;
    }

    const adapter = adapterFor(channel, creds);
    try {
      // Load saved credentials from file to pass to setup
      const credentialMap: Record<string, string> = {};
      for (const key of creds) {
        const val = await getCredential(channel, key);
        if (val) credentialMap[key] = val;
      }
      await adapter.setup({
        channel,
        enabled: true,
        credentials: credentialMap,
      });
      const result = await adapter.test();
      if (result.ok) {
        success(`${CHANNEL_DISPLAY_NAMES[channel] ?? channel}: connected`);
      } else {
        error(
          `${CHANNEL_DISPLAY_NAMES[channel] ?? channel}: ${result.error ?? "test failed"}`,
        );
        process.exitCode = 1;
      }
    } catch (err) {
      error(
        `${CHANNEL_DISPLAY_NAMES[channel] ?? channel}: ${err instanceof Error ? err.message : "unknown error"}`,
      );
      process.exitCode = 1;
    }
    return;
  }

  heading("Testing All Channels");
  const configured = await listConfiguredChannels();

  if (configured.length === 0) {
    warn(
      "No channels configured. Run `agentdial channels add <channel>` first.",
    );
    return;
  }

  const rows: { Channel: string; Status: string; Details: string }[] = [];
  const failed: ChannelType[] = [];

  for (const ch of configured) {
    const displayName = CHANNEL_DISPLAY_NAMES[ch] ?? ch;
    const creds = await listCredentials(ch);

    if (creds.length === 0) {
      rows.push({
        Channel: displayName,
        Status: chalk.yellow("no creds"),
        Details: "Run `agentdial channels add`",
      });
      failed.push(ch);
      continue;
    }

    if (!hasAdapter(ch)) {
      rows.push({
        Channel: displayName,
        Status: chalk.dim("no adapter"),
        Details: `${String(creds.length)} credentials stored`,
      });
      continue;
    }

    const adapter = adapterFor(ch, creds);
    try {
      const credentialMap: Record<string, string> = {};
      for (const key of creds) {
        const val = await getCredential(ch, key);
        if (val) credentialMap[key] = val;
      }
      await adapter.setup({
        channel: ch,
        enabled: true,
        credentials: credentialMap,
      });
      const result = await adapter.test();
      if (result.ok) {
        rows.push({
          Channel: displayName,
          Status: chalk.green("ok"),
          Details: "Connected",
        });
      } else {
        rows.push({
          Channel: displayName,
          Status: chalk.red("fail"),
          Details: result.error ?? "test failed",
        });
        failed.push(ch);
      }
    } catch (err) {
      rows.push({
        Channel: displayName,
        Status: chalk.red("error"),
        Details: err instanceof Error ? err.message : "unknown",
      });
      failed.push(ch);
    }
  }

  table(["Channel", "Status", "Details"], rows);

  // `channels remove` keeps the credentials, so a channel that is turned off does not fail the run
  const { channels } = await loadConfig();
  if (failed.some((ch) => channels?.[ch]?.enabled !== false)) {
    process.exitCode = 1;
  }
}
