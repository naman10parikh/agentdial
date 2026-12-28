import { randomUUID } from "node:crypto";
import {
  GatewayMessageSchema,
  GatewayResponseSchema,
} from "../adapters/types.js";
import type {
  ChannelType,
  GatewayMessage,
  GatewayResponse,
} from "../adapters/types.js";
import { sections } from "../adapters/slack.js";
import { withRunLog } from "./run-log.js";
import { callerOf } from "./twilio.js";

// ── Normalize incoming messages from any channel ──

interface RawChannelMessage {
  text?: string;
  content?: string;
  body?: string;
  message?: string;
  from?: string;
  sender?: string;
  userId?: string;
  user_id?: string;
  chatId?: string;
  chat_id?: string;
  threadId?: string;
  thread_id?: string;
  timestamp?: number;
  date?: number;
  ts?: string;
  /** Native message ID from the channel (e.g. Telegram message_id, Twilio MessageSid). */
  nativeId?: string;
}

export function normalizeMessage(
  raw: Record<string, unknown>,
  channel: ChannelType,
): GatewayMessage {
  // Handle Telegram nested format: { update_id, message: { text, from, chat } }
  const telegramMsg =
    raw.message && typeof raw.message === "object"
      ? (raw.message as Record<string, unknown>)
      : null;

  const text =
    (telegramMsg?.text as string) ??
    (raw.SpeechResult as string) ?? // Twilio voice transcription
    (raw.Body as string) ?? // Twilio SMS/WhatsApp body
    (raw.text as string) ??
    (raw.content as string) ??
    (raw.body as string) ??
    (typeof raw.message === "string" ? raw.message : "") ??
    "";

  // Telegram: from is nested in message.from.id or message.chat.id
  const telegramFrom = telegramMsg?.from as Record<string, unknown> | undefined;
  const telegramChat = telegramMsg?.chat as Record<string, unknown> | undefined;
  const caller =
    channel === "voice"
      ? callerOf(raw.From as string | undefined, raw.CallSid as string)
      : null;
  const from =
    caller ??
    (telegramFrom?.id != null ? String(telegramFrom.id) : null) ??
    (telegramChat?.id != null ? String(telegramChat.id) : null) ??
    (raw.From as string) ?? // Twilio capital-F From
    (raw.from as string) ??
    (raw.sender as string) ??
    (raw.userId as string) ??
    (raw.user_id as string) ??
    "unknown";
  const threadId =
    (raw.threadId as string) ??
    (raw.thread_id as string) ??
    (raw.chatId as string) ??
    (raw.chat_id as string) ??
    undefined;
  const timestamp =
    (raw.timestamp as number) ??
    (raw.date as number) ??
    (telegramMsg?.date as number) ??
    parseSlackTs(raw.ts as string | undefined) ??
    Date.now();

  const msg: GatewayMessage = {
    // The platform's own ID, so that a message sent again can be told from a new one
    id: String(
      raw.nativeId ?? raw.update_id ?? raw.MessageSid ?? randomUUID(),
    ),
    channel,
    from: String(from),
    text: String(text),
    timestamp,
    threadId: threadId ? String(threadId) : undefined,
    metadata:
      telegramChat?.id != null ? { chatId: telegramChat.id } : undefined,
  };

  return GatewayMessageSchema.parse(msg);
}

function parseSlackTs(ts: string | undefined): number | undefined {
  if (!ts) return undefined;
  const seconds = parseFloat(ts);
  if (isNaN(seconds)) return undefined;
  return Math.floor(seconds * 1000);
}

// ── Format response for a specific channel ──

interface ChannelFormattedResponse {
  channel: ChannelType;
  payload: Record<string, unknown>;
}

/** Twilio refuses a reply of 1600 characters or more, Discord one of more than 2000. */
const MAX_TEXT: Partial<Record<ChannelType, number>> = {
  sms: 1599,
  whatsapp: 1599,
  discord: 2000,
};

/** Discord shows cards as embeds and voice has none; every other channel reads them as text. */
function withCardText(
  response: GatewayResponse,
  channel: ChannelType,
): GatewayResponse {
  let text = response.text;
  const cards =
    channel === "discord" || channel === "voice" ? [] : response.cards;
  for (const card of cards ?? []) {
    text += `\n\n${card.title}`;
    if (card.description) text += `\n${card.description}`;
  }
  // A reply that is too long must not cost the reader all of it
  const max = MAX_TEXT[channel];
  if (max && text.length > max) {
    text = text.slice(0, max - 3).replace(/[\uD800-\uDBFF]$/, "") + "...";
  }
  return { ...response, text };
}

export function formatResponse(
  response: GatewayResponse,
  channel: ChannelType,
): ChannelFormattedResponse {
  const validated = withCardText(
    GatewayResponseSchema.parse(response),
    channel,
  );

  switch (channel) {
    case "telegram":
      return {
        channel,
        payload: {
          ...telegramText(validated.text),
          reply_markup: validated.actions
            ? {
                inline_keyboard: [
                  validated.actions.map((a) => ({
                    text: a.label,
                    ...(a.type === "url"
                      ? { url: a.value }
                      : { callback_data: a.value }),
                  })),
                ],
              }
            : undefined,
        },
      };

    case "discord":
      return {
        channel,
        payload: {
          content: validated.text,
          embeds: validated.cards?.map((c) => ({
            title: c.title,
            description: c.description,
            image: c.imageUrl ? { url: c.imageUrl } : undefined,
          })),
        },
      };

    case "slack":
      return {
        channel,
        payload: {
          text: validated.text,
          blocks: [
            ...sections(validated.text),
            ...(validated.actions?.map((a) => ({
              type: "actions",
              elements: [
                {
                  type: a.type === "url" ? "button" : "button",
                  text: { type: "plain_text", text: a.label },
                  ...(a.type === "url" ? { url: a.value } : { value: a.value }),
                },
              ],
            })) ?? []),
          ],
        },
      };

    default:
      return {
        channel,
        payload: { text: validated.text },
      };
  }
}

const TELEGRAM_MAX_TEXT = 4096;

/** Every complete piece of Telegram's legacy Markdown: escapes, code, bold, italic, links. */
const TELEGRAM_ENTITIES =
  /\\[_*`[]|```[\s\S]*?```|`(?!``)[^`]*`|\*[^*]*\*|_[^_]*_|\[[^\]]*\](?:\([^)]*\))?/g;

/**
 * Telegram refuses a whole message that is too long or has an unclosed Markdown mark,
 * and a webhook reply never hears about it. Cut the first, send the second as plain text.
 */
function telegramText(text: string): { text: string; parse_mode?: string } {
  const fits =
    text.length > TELEGRAM_MAX_TEXT
      ? text
          .slice(0, TELEGRAM_MAX_TEXT - 1)
          .replace(/[\uD800-\uDBFF]$/, "") + "…"
      : text;
  const unclosed = /[_*`[]/.test(fits.replace(TELEGRAM_ENTITIES, ""));
  return unclosed ? { text: fits } : { text: fits, parse_mode: "Markdown" };
}

// ── Route message to agent backend ──

/** How many answers are kept for a message that comes again. */
const KEPT_ANSWERS = 1000;

/**
 * Ask the agent once per message. A platform sends a message again when the answer is slow or
 * lost, and the agent must not act on it twice. After an error, the next delivery asks again.
 */
export function askOnce(
  ask: (msg: GatewayMessage) => Promise<GatewayResponse>,
): (msg: GatewayMessage) => Promise<GatewayResponse> {
  const answers = new Map<string, Promise<GatewayResponse>>();
  return (msg) => {
    const key = JSON.stringify([msg.channel, msg.id, msg.from]);
    let answer = answers.get(key);
    if (!answer) {
      answer = ask(msg);
      answer.catch(() => answers.delete(key));
      answers.set(key, answer);
      const [oldest] = answers.keys();
      if (answers.size > KEPT_ANSWERS && oldest) answers.delete(oldest);
    }
    return answer;
  };
}

export async function routeMessage(
  msg: GatewayMessage,
  agentUrl: string,
): Promise<GatewayResponse> {
  // Observability spine: every dispatched message is timed and appended to the
  // append-only run-log (logs/runs.jsonl) with channel + reply-length metrics.
  // withRunLog is best-effort and re-throws the real error after logging, so the
  // delivery contract (and the 503-on-non-200 behavior below) is unchanged.
  return withRunLog(
    { kind: "dispatch", channel: msg.channel },
    async () => {
      const res = await fetch(agentUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(msg),
        signal: AbortSignal.timeout(30_000),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "unknown error");
        throw new Error(`Agent returned ${String(res.status)}: ${body}`);
      }

      const data = (await res.json()) as unknown;
      return GatewayResponseSchema.parse(data);
    },
  );
}
