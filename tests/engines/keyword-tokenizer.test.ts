import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TOKENIZER_CONFIG,
  buildTokenQueryPartitionKeys,
  buildTokenWritePartitionKey,
  resolveWriteShard,
  tokenizeSearchText,
} from '../../src/server/engines/keyword-tokenizer';

describe('Tokenized Inverted Search & Consistent Hashing', () => {
  it('normalizes and extracts non-stopword tokens', () => {
    const tokens = tokenizeSearchText('Bata Snow Trek Boots for Manali');
    assert.deepEqual(tokens, ['bata', 'snow', 'trek', 'boots', 'manali']);
  });

  it('maps hot keywords deterministically to consistent-hash shard PKs and fans out O(1) query keys', () => {
    const shardA = resolveWriteShard('bata', 'ITEM-BATA-BOOTS-01');
    const shardB = resolveWriteShard('bata', 'ITEM-BATA-BOOTS-01');
    assert.equal(shardA, shardB);
    assert.ok(shardA >= 0 && shardA < DEFAULT_TOKENIZER_CONFIG.shardCount);

    const writePk = buildTokenWritePartitionKey('bata', 'ITEM-BATA-BOOTS-01');
    assert.equal(writePk, `TOKEN#bata#${shardA}`);

    const queryPks = buildTokenQueryPartitionKeys('Bata');
    assert.equal(queryPks.length, DEFAULT_TOKENIZER_CONFIG.shardCount);
    assert.ok(queryPks.includes(writePk));
  });
});
