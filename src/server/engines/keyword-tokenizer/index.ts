/**
 * Pure TypeScript Tokenized Inverted Search Engine with FNV-1a Consistent Hashing.
 * Zero external runtime dependencies.
 */

const DEFAULT_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

export interface TokenizerConfig {
  readonly shardCount: number;
  readonly minTokenLength: number;
  readonly hotKeywords?: readonly string[];
}

export const DEFAULT_TOKENIZER_CONFIG: TokenizerConfig = {
  shardCount: 8,
  minTokenLength: 2,
  hotKeywords: ['bata', 'jacket', 'boots', 'thermal', 'manali', 'gloves', 'wool', 'snow'],
};

/**
 * Normalizes and tokenizes product titles, brands, and descriptions into unique lowercase keywords.
 * Example: "Bata Snow Trek Boots" -> ["bata", "snow", "trek", "boots"]
 */
export function tokenizeSearchText(
  text: string,
  config: TokenizerConfig = DEFAULT_TOKENIZER_CONFIG,
): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= config.minTokenLength && !DEFAULT_STOP_WORDS.has(t));

  return Array.from(new Set(cleaned));
}

/**
 * Deterministic 32-bit FNV-1a hash for consistent-hashing shard selection.
 */
export function fnv1aHash32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Determines the consistent-hashing shard index for writing an item under a keyword token.
 * Hot keywords are distributed evenly across `0..shardCount-1` based on `itemId` hash;
 * non-hot keywords always map to shard `0` (or can still be sharded uniformly).
 */
export function resolveWriteShard(
  keyword: string,
  itemId: string,
  config: TokenizerConfig = DEFAULT_TOKENIZER_CONFIG,
): number {
  const normalized = keyword.trim().toLowerCase();
  const isHot = config.hotKeywords?.includes(normalized) ?? true;
  if (!isHot || config.shardCount <= 1) {
    return 0;
  }
  return fnv1aHash32(`${normalized}#${itemId}`) % config.shardCount;
}

/**
 * Returns the exact DynamoDB partition key `TOKEN#<keyword>#<shard>` for a write.
 */
export function buildTokenWritePartitionKey(
  keyword: string,
  itemId: string,
  config: TokenizerConfig = DEFAULT_TOKENIZER_CONFIG,
): string {
  const normalized = keyword.trim().toLowerCase();
  const shard = resolveWriteShard(normalized, itemId, config);
  return `TOKEN#${normalized}#${shard}`;
}

/**
 * Returns all `TOKEN#<keyword>#<shard>` partition keys to query in parallel for a keyword.
 * Hot keywords fan out across `shardCount` partitions in O(1) Query calls (no table Scan).
 */
export function buildTokenQueryPartitionKeys(
  rawQuery: string,
  config: TokenizerConfig = DEFAULT_TOKENIZER_CONFIG,
): string[] {
  const tokens = tokenizeSearchText(rawQuery, config);
  if (tokens.length === 0) {
    return [];
  }
  const primary = tokens[0] as string;
  const isHot = config.hotKeywords?.includes(primary) ?? true;
  if (!isHot || config.shardCount <= 1) {
    return [`TOKEN#${primary}#0`];
  }
  const keys: string[] = [];
  for (let shard = 0; shard < config.shardCount; shard += 1) {
    keys.push(`TOKEN#${primary}#${shard}`);
  }
  return keys;
}
