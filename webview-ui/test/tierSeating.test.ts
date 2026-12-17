/**
 * Tier-zone seating with the shipped default layout's real Areas: workers sit
 * in Free Pool, Gemini in Gemini Lab, nickname-less sessions in Brain, and a
 * worker spills into another Area before it takes the Brain desk.
 *
 * Run with: npm test
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, test } from 'vitest';

import { OfficeState } from '../src/office/engine/officeState.js';
import type { LoadedAssetData } from '../src/office/layout/furnitureCatalog.js';
import { buildDynamicCatalog } from '../src/office/layout/furnitureCatalog.js';
import type { OfficeLayout } from '../src/office/types.js';

type CatalogAsset = LoadedAssetData['catalog'][number];

beforeAll(() => {
  const chair = (id: string, orientation: string): CatalogAsset => ({
    id,
    label: id,
    category: 'chairs',
    width: 16,
    height: 16,
    footprintW: 1,
    footprintH: 1,
    isDesk: false,
    orientation,
  });
  const catalog = [
    chair('CUSHIONED_CHAIR_BACK', 'back'),
    chair('CUSHIONED_CHAIR_FRONT', 'front'),
  ];
  assert.ok(
    buildDynamicCatalog({
      catalog,
      sprites: Object.fromEntries(catalog.map((a) => [a.id, [['c']]])),
    }),
  );
});

function defaultLayout(): OfficeLayout {
  return JSON.parse(
    readFileSync(join(__dirname, '../public/assets/default-layout-2.json'), 'utf-8'),
  ) as OfficeLayout;
}

function zoneOf(os: OfficeState, id: number): string | null {
  const seatId = os.characters.get(id)!.seatId!;
  return os.seatZone(seatId);
}

describe('tier-zone seating on the default layout', () => {
  test('eight ao-coder agents sit in Free Pool', () => {
    const os = new OfficeState(defaultLayout());
    for (let id = 1; id <= 8; id++) {
      os.addJoiningAgent(id, 0, 0, undefined, undefined, 'ao-coder | x');
      assert.equal(zoneOf(os, id), 'Free Pool', `agent ${id}`);
    }
  });

  test('the ninth ao-coder spills into another Area and does not take the Brain desk', () => {
    const os = new OfficeState(defaultLayout());
    for (let id = 1; id <= 9; id++) {
      os.addJoiningAgent(id, 0, 0, undefined, undefined, 'ao-coder | x');
    }
    const ninthZone = zoneOf(os, 9);
    assert.notEqual(ninthZone, 'Brain');
    assert.ok(
      ninthZone === 'Gemini Lab' || ninthZone === 'Haiku Desk' || ninthZone === 'Lounge',
      `ninth sat in ${ninthZone}`,
    );
  });

  test('a gemini agent sits in Gemini Lab and a nickname-less agent sits in Brain', () => {
    const os = new OfficeState(defaultLayout());
    os.addJoiningAgent(1, 0, 0, undefined, undefined, 'gemini | x');
    assert.equal(zoneOf(os, 1), 'Gemini Lab');
    os.addJoiningAgent(2, 0, 0, undefined, undefined, undefined);
    assert.equal(zoneOf(os, 2), 'Brain');
  });

  test('a Directory mapping through areaMappings beats the nickname', () => {
    const os = new OfficeState(defaultLayout());
    os.setAreaMappings({ web: ['Haiku Desk'] });
    os.addAgent(1, 0, 0, undefined, true, 'web', undefined, 'gemini | x');
    assert.equal(zoneOf(os, 1), 'Haiku Desk');
  });

  test('a layout without areas seats as before (unzoned, any free seat)', () => {
    const layout = defaultLayout();
    delete layout.areaTiles;
    const os = new OfficeState(layout);
    os.addJoiningAgent(1, 0, 0, undefined, undefined, 'ao-coder | x');
    assert.ok(os.characters.get(1)!.seatId, 'seated');
    assert.equal(zoneOf(os, 1), null, 'no area labels');
    for (let id = 2; id <= 13; id++) {
      os.addJoiningAgent(id, 0, 0, undefined, undefined, 'ao-coder | x');
      assert.ok(os.characters.get(id)!.seatId, `agent ${id} seated`);
    }
    os.addJoiningAgent(14, 0, 0, undefined, undefined, 'ao-coder | x');
    assert.equal(os.characters.get(14)!.seatId, null, 'all 13 seats taken');
  });
});
