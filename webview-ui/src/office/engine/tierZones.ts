/**
 * Tier-zone seat preference: which named Area of the office an agent belongs in,
 * decided from its Nickname. Pure (no React, no office state). The rule table is
 * data at the top of the file so a human can edit it; first match wins.
 */

export const BRAIN_ZONE = 'Brain';
export const FREE_POOL_ZONE = 'Free Pool';
export const GEMINI_ZONE = 'Gemini Lab';
export const HAIKU_ZONE = 'Haiku Desk';
export const LOUNGE_ZONE = 'Lounge';

interface TierZoneRule {
  /** Tested against the lower-case nickname part before the first `|`, trimmed. */
  match: (key: string) => boolean;
  zones: string[];
}

const TIER_ZONE_RULES: TierZoneRule[] = [
  // Haiku is checked before the generic rules so "haiku | claude subagent"
  // lands in Haiku Desk.
  { match: (key) => key.includes('haiku'), zones: [HAIKU_ZONE] },
  // The orchestrator / Claude family sits in the Brain room.
  {
    match: (key) => ['brain', 'claude', 'opus', 'sonnet', 'orchestrator'].some((s) => key.includes(s)),
    zones: [BRAIN_ZONE],
  },
  // Gemini / Antigravity workers sit in the Gemini Lab.
  {
    match: (key) => ['gemini', 'agy', 'antigravity'].some((s) => key.includes(s)),
    zones: [GEMINI_ZONE],
  },
  // AO workers and the other CLI workers sit in the Free Pool (also the fallback).
  {
    match: (key) =>
      key.startsWith('ao-') ||
      ['omniroute', 'opencode', 'deepseek'].some((s) => key.includes(s)),
    zones: [FREE_POOL_ZONE],
  },
];

/** Preferred Area labels for an agent's Nickname; `[]` means no preference. */
export function zonesForNickname(nickname: string | undefined): string[] {
  const key = nickname?.split('|')[0]?.trim().toLowerCase() ?? '';
  // No Nickname: a Claude Code session adopted from hooks or transcripts (the orchestrator).
  if (!key) return [BRAIN_ZONE];
  for (const rule of TIER_ZONE_RULES) {
    if (rule.match(key)) return [...rule.zones];
  }
  // Workers are the common case.
  return [FREE_POOL_ZONE];
}
