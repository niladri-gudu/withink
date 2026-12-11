/**
 * Redaction helpers for client-submitted error reports.
 *
 * The monitoring endpoint is anonymous and its payload is client-controlled, so
 * everything it forwards to the server log (and any external log drain) must be
 * assumed to contain whatever the browser was looking at. These helpers strip
 * the two highest-risk pieces:
 *
 * - Free text (`message`, `stack`) is pattern-redacted (quoted strings, emails,
 *   UUIDs, hex keys, recovery codes).
 * - URLs are reduced to origin + pathname, dropping the query string and hash,
 *   which are the parts most likely to carry a typed search term or identifier.
 */

export function scrubContent(text: string): string {
  if (!text) return text;
  return (
    text
      // Redact quoted strings (single quotes, double quotes, backticks)
      .replace(/(["'`])(?:\\.|[^\\])*?\1/g, "$1[REDACTED]$1")
      // Redact email addresses
      .replace(
        /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
        "[REDACTED_EMAIL]",
      )
      // Redact potential session keys/UUIDs
      .replace(
        /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g,
        "[REDACTED_UUID]",
      )
      // Redact potential hex keys (like 32-byte master key which is 64 hex characters)
      .replace(/\b[0-9a-fA-F]{64}\b/g, "[REDACTED_HEX_64]")
      .replace(/\b[0-9a-fA-F]{32}\b/g, "[REDACTED_HEX_32]")
      // Redact recovery keys (160-bit base32, grouped or contiguous).
      .replace(
        /\b[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}\b/g,
        "[REDACTED_RECOVERY_CODE]",
      )
      .replace(/\b[A-Z2-7]{32}\b/g, "[REDACTED_RECOVERY_CODE]")
  );
}

/** Reduces a reported URL to `origin + pathname`, never query or fragment. */
export function scrubErrorUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return scrubContent(`${parsed.origin}${parsed.pathname}`);
  } catch {
    return "[REDACTED_URL]";
  }
}
