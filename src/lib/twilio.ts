/**
 * Shared Twilio API helpers used by SMS, WhatsApp, and Voice adapters.
 */

export const TWILIO_API_BASE =
  "https://api.twilio.com/2010-04-01/Accounts/" as const;

export interface TwilioApiResponse {
  sid?: string;
  status?: string;
  message?: string;
  code?: number;
  friendly_name?: string;
  incoming_phone_number?: Array<{ phone_number: string; status: string }>;
}

export function basicAuth(sid: string, token: string): string {
  return `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
}

/**
 * Text for a TwiML reply. XML cannot hold most control characters, even escaped: over one of them
 * (a terminal color code, a page break) Twilio cannot read the reply at all, so each becomes a space.
 */
export function escapeXml(text: string): string {
  return text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** What Twilio sends as the number of a caller who hides it: a word, or that word typed on a phone's keys. */
const HIDDEN_NUMBER =
  /^(?:anonymous|blocked|restricted|unavailable|unknown|\+(?:266696687|2562533|7378742833|86282452253|8656696))$/i;

/** Who is calling. A call with no number is its own sender, so callers never share a history. */
export function callerOf(
  number: string | undefined,
  callId: string | undefined,
): string | undefined {
  return number && !HIDDEN_NUMBER.test(number) ? number : callId;
}

export async function twilioFetch(
  accountSid: string,
  authToken: string,
  path: string,
  options: RequestInit = {},
): Promise<TwilioApiResponse> {
  const url = `${TWILIO_API_BASE}${accountSid}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: basicAuth(accountSid, authToken),
      "Content-Type": "application/x-www-form-urlencoded",
      ...options.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Twilio API ${res.status}: ${text}`);
  }
  return res.json() as Promise<TwilioApiResponse>;
}
