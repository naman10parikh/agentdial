import chalk from "chalk";
import { loadConfig } from "../lib/config.js";
import { listConfiguredChannels, listCredentials } from "../lib/credentials.js";
import { parseIdentity } from "../lib/identity.js";
import {
  banner,
  heading,
  table,
  info,
  success,
  warn,
  error,
} from "../lib/ui.js";
import {
  DEFAULT_IDENTITY_FILE,
  CHANNEL_DISPLAY_NAMES,
  FREE_CHANNELS,
} from "../lib/constants.js";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

interface StatusOutput {
  identity: { name: string; version: string; channels: number } | null;
  channels: Array<{
    name: string;
    enabled: boolean;
    credentials: number;
  }>;
  gateway: { configured: boolean; port: number; agentUrl: string | null };
}

export async function cmdStatus(opts: { json?: boolean }): Promise<void> {
  const config = await loadConfig();
  const identityPath = resolve(config.identityFile);
  const configured = await listConfiguredChannels();

  // Identity
  let identityStatus: StatusOutput["identity"] = null;
  let identityError: string | null = null;
  if (existsSync(identityPath)) {
    try {
      const identity = await parseIdentity(identityPath);
      const enabledCount = Object.values(identity.channels ?? {}).filter(
        (c) => c.enabled,
      ).length;
      identityStatus = {
        name: identity.name,
        version: identity.version,
        channels: enabledCount,
      };
    } catch (err) {
      identityError = err instanceof Error ? err.message : String(err);
    }
  }

  // Channels
  const channelStatuses: StatusOutput["channels"] = [];
  for (const ch of configured) {
    const creds = await listCredentials(ch);
    const chConfig = config.channels?.[ch];
    channelStatuses.push({
      name: ch,
      // Serve runs a configured channel unless it is saved as disabled
      enabled: chConfig?.enabled ?? true,
      credentials: creds.length,
    });
  }

  const output: StatusOutput = {
    identity: identityStatus,
    channels: channelStatuses,
    gateway: {
      configured: !!config.agentUrl,
      port: config.gatewayPort,
      agentUrl: config.agentUrl ?? null,
    },
  };

  if (opts.json) {
    console.log(JSON.stringify(output, null, 2));
    return;
  }

  banner();
  heading("Identity");

  if (identityStatus) {
    success(`${identityStatus.name} v${identityStatus.version}`);
    info(`${String(identityStatus.channels)} channels enabled in IDENTITY.md`);
  } else if (identityError) {
    // Do not send the user to setup here: it writes a new file over one it cannot read
    error(`Could not read ${identityPath}: ${identityError}`);
    info("Fix the file by hand. `agentdial setup` would replace it.");
  } else {
    warn("No IDENTITY.md found. Run `agentdial setup` to create one.");
  }

  heading("Channels");

  if (channelStatuses.length === 0) {
    info("No channels configured.");
  } else {
    const rows = channelStatuses.map((ch) => ({
      Channel: CHANNEL_DISPLAY_NAMES[ch.name] ?? ch.name,
      Status: ch.enabled ? chalk.green("enabled") : chalk.yellow("disabled"),
      Credentials:
        ch.credentials > 0
          ? chalk.green(`${String(ch.credentials)} keys`)
          : chalk.red("none"),
      Cost: FREE_CHANNELS.has(ch.name) ? "free" : "paid",
    }));
    table(["Channel", "Status", "Credentials", "Cost"], rows);
  }

  heading("Gateway");

  if (config.agentUrl) {
    success(`Agent URL: ${config.agentUrl}`);
  } else {
    warn("No agent URL configured.");
  }
  info(`Port: ${String(config.gatewayPort)}`);
}
