export const MAX_CHAT_MESSAGE_LENGTH = 500
export const MAX_REPLY_MESSAGE_LENGTH = 500
export const MAX_AUTHOR_NAME_LENGTH = 80

const DANGEROUS_BLOCK_PATTERN =
  /<\s*(script|style|iframe|object|embed|svg|math|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi
const HTML_TAG_PATTERN = /<\/?[a-zA-Z][^>]*>/g
const DANGEROUS_URI_PATTERN = /\b(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g
const BIDI_OVERRIDE_PATTERN = /[\u202A-\u202E\u2066-\u2069]/g
const WHITESPACE_RUN_PATTERN = /[\r\n\t\f\v]+/g

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

function escapeHtmlChars(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch)
}

function stripUnsafeMarkupAndControlChars(raw: string): string {
  return raw
    .replace(DANGEROUS_BLOCK_PATTERN, " ")
    .replace(HTML_TAG_PATTERN, "")
    .replace(DANGEROUS_URI_PATTERN, "")
    .replace(CONTROL_CHAR_PATTERN, "")
    .replace(BIDI_OVERRIDE_PATTERN, "")
    .replace(WHITESPACE_RUN_PATTERN, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
}

/**
 * Strictly sanitizes incoming live chat messages from external platforms:
 * - Removes script/style/iframe/svg blocks and HTML tags
 * - Removes dangerous URI schemes (javascript:, vbscript:, data:text/html)
 * - Strips ASCII control characters and Unicode BiDi spoofing characters
 * - Escapes remaining HTML metacharacters (&, <, >, ", ')
 * - Enforces a hard character cap
 */
export function sanitizeChatMessage(
  raw: unknown,
  maxLength: number = MAX_CHAT_MESSAGE_LENGTH,
): string {
  if (typeof raw !== "string") return ""
  const stripped = stripUnsafeMarkupAndControlChars(raw)
  const escaped = escapeHtmlChars(stripped)
  if (escaped.length <= maxLength) return escaped
  return escaped.slice(0, maxLength).trimEnd()
}

/**
 * Sanitizes an author's display name for safe UI rendering.
 */
export function sanitizeAuthorName(raw: unknown, fallback = "Viewer"): string {
  if (typeof raw !== "string") return fallback
  const cleaned = sanitizeChatMessage(raw, MAX_AUTHOR_NAME_LENGTH)
  return cleaned.length > 0 ? cleaned : fallback
}

/**
 * Validates and sanitizes an outgoing creator reply before dispatching to a platform API.
 * Strips dangerous blocks, HTML tags, control characters, and BiDi overrides, and enforces length caps.
 */
export function sanitizeReplyInput(
  raw: unknown,
  maxLength: number = MAX_REPLY_MESSAGE_LENGTH,
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "Reply message must be a string." }
  }

  const cleaned = stripUnsafeMarkupAndControlChars(raw).replace(/[<>]/g, "").trim()

  if (!cleaned) {
    return { ok: false, error: "Reply message cannot be empty." }
  }

  if (cleaned.length > maxLength) {
    return {
      ok: false,
      error: `Reply message exceeds the ${maxLength}-character limit.`,
    }
  }

  return { ok: true, text: cleaned }
}
