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
