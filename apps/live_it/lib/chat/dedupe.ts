import type { ChatPlatform, UnifiedChatMessage } from "./types"

export const DEFAULT_MAX_DEDUPE_ENTRIES = 5000

/**
 * Builds the deterministic deduplication key for a platform message.
 * Keyed strictly by (source, externalMessageId) so reconnect replays collapse
 * while distinct messages with identical text/author are preserved.
 */
export function buildDedupeKey(source: ChatPlatform, externalMessageId: string): string {
  return `${source}:${externalMessageId.trim()}`
}

export function compareChatMessages(a: UnifiedChatMessage, b: UnifiedChatMessage): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs
  }
  if (a.source !== b.source) {
    return a.source < b.source ? -1 : 1
  }
  if (a.externalMessageId !== b.externalMessageId) {
    return a.externalMessageId < b.externalMessageId ? -1 : 1
  }
  return 0
}

export interface DedupeResult {
  messages: UnifiedChatMessage[]
  duplicatesDropped: number
}

/**
 * Stateless batch deduplication + deterministic chronological sort.
 */
export function dedupeMessages(incoming: readonly UnifiedChatMessage[]): DedupeResult {
  const seen = new Set<string>()
  const unique: UnifiedChatMessage[] = []
  let duplicatesDropped = 0

  for (const msg of incoming) {
    const key = buildDedupeKey(msg.source, msg.externalMessageId)
    if (seen.has(key)) {
      duplicatesDropped += 1
      continue
    }
    seen.add(key)
    unique.push({ ...msg, id: key })
  }

  unique.sort(compareChatMessages)
  return { messages: unique, duplicatesDropped }
}

/**
 * Stateful bounded deduplicator for polling / reconnect-replay streams.
 */
export class ChatMessageDeduper {
  private readonly maxEntries: number
  private readonly entries = new Map<string, UnifiedChatMessage>()

  constructor(maxEntries: number = DEFAULT_MAX_DEDUPE_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries)
  }

  get size(): number {
    return this.entries.size
  }

  has(source: ChatPlatform, externalMessageId: string): boolean {
    return this.entries.has(buildDedupeKey(source, externalMessageId))
  }

  add(message: UnifiedChatMessage): boolean {
    const key = buildDedupeKey(message.source, message.externalMessageId)
    if (this.entries.has(key)) {
      return false
    }

    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey)
      }
    }

    this.entries.set(key, { ...message, id: key })
    return true
  }

  merge(incoming: readonly UnifiedChatMessage[]): {
    added: UnifiedChatMessage[]
    duplicatesDropped: number
    all: UnifiedChatMessage[]
  } {
    const added: UnifiedChatMessage[] = []
    let duplicatesDropped = 0

    for (const msg of incoming) {
      const key = buildDedupeKey(msg.source, msg.externalMessageId)
      if (this.entries.has(key)) {
        duplicatesDropped += 1
        continue
      }
      const normalized = { ...msg, id: key }
      this.add(normalized)
      added.push(normalized)
    }

    const all = Array.from(this.entries.values()).sort(compareChatMessages)
    added.sort(compareChatMessages)
    return { added, duplicatesDropped, all }
  }

  list(): UnifiedChatMessage[] {
    return Array.from(this.entries.values()).sort(compareChatMessages)
  }

  clear(): void {
    this.entries.clear()
  }
}
