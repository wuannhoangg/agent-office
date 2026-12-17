/**
 * Tier-zone seat preference from a Nickname (pure rule table).
 *
 * Run with: npm test
 */

import assert from 'node:assert/strict';

import { describe, test } from 'vitest';

import {
  BRAIN_ZONE,
  FREE_POOL_ZONE,
  GEMINI_ZONE,
  HAIKU_ZONE,
  LOUNGE_ZONE,
  zonesForNickname,
} from '../src/office/engine/tierZones.js';

describe('zonesForNickname', () => {
  test('undefined and empty nicknames are the Brain orchestrator', () => {
    assert.deepEqual(zonesForNickname(undefined), [BRAIN_ZONE]);
    assert.deepEqual(zonesForNickname(''), [BRAIN_ZONE]);
    assert.deepEqual(zonesForNickname('   '), [BRAIN_ZONE]);
    assert.deepEqual(zonesForNickname(' | worker'), [BRAIN_ZONE]);
  });

  test('Brain rules: brain, claude, opus, sonnet, orchestrator', () => {
    for (const name of [
      'brain | x',
      'claude',
      'opus | coder',
      'sonnet | review',
      'orchestrator',
      'MY-CLAUDE-SESSION',
    ]) {
      assert.deepEqual(zonesForNickname(name), [BRAIN_ZONE], name);
    }
  });

  test('Haiku rule wins over the generic Claude rules', () => {
    assert.deepEqual(zonesForNickname('haiku'), [HAIKU_ZONE]);
    assert.deepEqual(zonesForNickname('haiku | claude subagent'), [HAIKU_ZONE]);
    assert.deepEqual(zonesForNickname('claude-haiku'), [HAIKU_ZONE]);
    assert.deepEqual(zonesForNickname('HAIKU | x'), [HAIKU_ZONE]);
  });

  test('Gemini rules: gemini, agy, antigravity', () => {
    assert.deepEqual(zonesForNickname('gemini | reviewer'), [GEMINI_ZONE]);
    assert.deepEqual(zonesForNickname('agy'), [GEMINI_ZONE]);
    assert.deepEqual(zonesForNickname('antigravity worker'), [GEMINI_ZONE]);
    assert.deepEqual(zonesForNickname('Gemini | Haiku'), [GEMINI_ZONE]);
  });

  test('Free Pool rules: ao- prefix, omniroute, opencode, deepseek, and fallback', () => {
    assert.deepEqual(zonesForNickname('ao-coder | glm-4.7-flash'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('ao-fast | plugsky-lite'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('omniroute'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('opencode | x'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('DeepSeek | x'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('mystery-worker'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('x | claude'), [FREE_POOL_ZONE]);
  });

  test('case-insensitive and only the part before the first pipe counts', () => {
    assert.deepEqual(zonesForNickname('  OPUS  | gemini'), [BRAIN_ZONE]);
    assert.deepEqual(zonesForNickname('AO-CODER | haiku'), [FREE_POOL_ZONE]);
    assert.deepEqual(zonesForNickname('GEMINI'), [GEMINI_ZONE]);
    assert.deepEqual(zonesForNickname('x-ao-coder'), [FREE_POOL_ZONE]);
  });

  test('the five zone labels are exported as spelled in the layout', () => {
    assert.equal(BRAIN_ZONE, 'Brain');
    assert.equal(FREE_POOL_ZONE, 'Free Pool');
    assert.equal(GEMINI_ZONE, 'Gemini Lab');
    assert.equal(HAIKU_ZONE, 'Haiku Desk');
    assert.equal(LOUNGE_ZONE, 'Lounge');
  });
});
