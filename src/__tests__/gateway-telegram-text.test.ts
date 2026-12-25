import { describe, it, expect } from "vitest";
import { formatResponse } from "../lib/gateway.js";

describe("formatResponse: text Telegram would refuse", () => {
  it.each(["Set agent_url in IDENTITY.md", "2 * 3 = 6", "```js\nopen block"])(
    "sends an unclosed mark as plain text: %s",
    (text) => {
      const { payload } = formatResponse({ text }, "telegram");
      expect(payload.text).toBe(text);
      expect(payload.parse_mode).toBeUndefined();
    },
  );

  it.each([
    "*bold* and _italic_",
    "`agent_url` is set",
    "[docs](https://example.com/a_b)",
    "agent\\_url",
  ])("keeps Markdown for complete marks: %s", (text) => {
    const { payload } = formatResponse({ text }, "telegram");
    expect(payload.text).toBe(text);
    expect(payload.parse_mode).toBe("Markdown");
  });

  it("cuts a reply over 4096 characters", () => {
    const { payload } = formatResponse({ text: "a".repeat(5000) }, "telegram");
    expect(payload.text).toHaveLength(4096);
  });
});
