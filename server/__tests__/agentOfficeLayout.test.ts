/**
 * The agent-office default layout (webview-ui/public/assets/default-layout-2.json):
 * parses through layoutFromJson as revision 2 on a 40x26 grid, places only real
 * catalog furniture legally without overlaps, seats at least 13 workstations
 * paired with PCs, and keeps every seat reachable from the lounge through the
 * door gaps.
 */

import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';

import type { FurnitureCatalog, OfficeLayout } from '../../core/src/layout/index.js';
import {
  catalogEntry,
  createFurnitureCatalog,
  isWalkable,
  layoutFromJson,
  layoutToSeats,
  pairWorkstations,
  TileType,
  walkGrid,
} from '../../core/src/layout/index.js';
import { loadFurnitureAssets } from '../src/assetLoader.js';

const ASSETS_ROOT = path.resolve(__dirname, '../../webview-ui/public');
const LAYOUT_PATH = path.join(ASSETS_ROOT, 'assets', 'default-layout-2.json');

let catalog: FurnitureCatalog;
let layout: OfficeLayout;

beforeAll(async () => {
  const loaded = await loadFurnitureAssets(ASSETS_ROOT);
  if (!loaded) throw new Error('bundled furniture did not load');
  const built = createFurnitureCatalog(loaded.catalog);
  if (!built) throw new Error('catalogue came out empty');
  catalog = built;

  const parsed = layoutFromJson(JSON.parse(fs.readFileSync(LAYOUT_PATH, 'utf-8')) as unknown);
  if (!parsed) throw new Error('default-layout-2.json is not a layout');
  layout = parsed;
});

/** 4-connected flood fill over walkable tiles, as findPath walks. */
function flood(
  start: { col: number; row: number },
  tileMap: ReturnType<typeof walkGrid>['tileMap'],
  blocked: Set<string>,
): Set<string> {
  const startKey = `${start.col},${start.row}`;
  const reached = new Set<string>([startKey]);
  const queue: Array<{ col: number; row: number }> = [start];
  const steps = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ] as const;

  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (const [dc, dr] of steps) {
      const col = at.col + dc;
      const row = at.row + dr;
      const key = `${col},${row}`;
      if (reached.has(key)) continue;
      if (!isWalkable(col, row, tileMap, blocked)) continue;
      reached.add(key);
      queue.push({ col, row });
    }
  }
  return reached;
}

describe('default-layout-2.json', () => {
  it('parses as revision 2 on a 40x26 grid with parallel arrays', () => {
    expect(layout.layoutRevision).toBe(2);
    expect(layout.cols).toBe(40);
    expect(layout.rows).toBe(26);
    expect(layout.tiles).toHaveLength(layout.cols * layout.rows);
    expect(layout.tileColors).toHaveLength(layout.tiles.length);
    expect(layout.areaTiles).toHaveLength(layout.tiles.length);

    const labels = new Set((layout.areas ?? []).map((area) => area.label));
    expect(labels.size).toBe(5);
    for (const label of layout.areaTiles ?? []) {
      if (label !== null) expect(labels.has(label)).toBe(true);
    }
  });

  it('uses only loaded catalog types and puts furniture on valid tiles', () => {
    for (const item of layout.furniture) {
      const entry = catalogEntry(catalog, item.type);
      expect(entry, `unknown furniture type ${item.type}`).toBeDefined();
      if (!entry) continue;

      for (let dr = 0; dr < entry.footprintH; dr++) {
        for (let dc = 0; dc < entry.footprintW; dc++) {
          const col = item.col + dc;
          const row = item.row + dr;

          if (entry.canPlaceOnWalls) {
            // Wall items: only the bottom row must stand on wall tiles; upper rows may hang above.
            if (dr !== entry.footprintH - 1) continue;
            expect(row, `${item.type} wall row out of bounds`).toBeGreaterThanOrEqual(0);
            expect(row).toBeLessThan(layout.rows);
            expect(col, `${item.type} wall column out of bounds`).toBeGreaterThanOrEqual(0);
            expect(col).toBeLessThan(layout.cols);
            expect(layout.tiles[row * layout.cols + col], `${item.type} off the wall`).toBe(
              TileType.WALL,
            );
            continue;
          }

          expect(row, `${item.type} row out of bounds`).toBeGreaterThanOrEqual(0);
          expect(row).toBeLessThan(layout.rows);
          expect(col, `${item.type} column out of bounds`).toBeGreaterThanOrEqual(0);
          expect(col).toBeLessThan(layout.cols);
          const tile = layout.tiles[row * layout.cols + col];
          expect(tile, `${item.type} on VOID at ${col},${row}`).not.toBe(TileType.VOID);
          expect(tile, `${item.type} on WALL at ${col},${row}`).not.toBe(TileType.WALL);
        }
      }
    }
  });

  it('has no overlapping footprints except items allowed on surfaces', () => {
    const occupied = new Map<string, string>();
    for (const item of layout.furniture) {
      const entry = catalogEntry(catalog, item.type);
      if (!entry) continue;
      for (let dr = 0; dr < entry.footprintH; dr++) {
        for (let dc = 0; dc < entry.footprintW; dc++) {
          const key = `${item.col + dc},${item.row + dr}`;
          const otherType = occupied.get(key);
          if (otherType !== undefined) {
            const other = catalogEntry(catalog, otherType);
            const allowed = entry.canPlaceOnSurfaces === true || other?.canPlaceOnSurfaces === true;
            expect(allowed, `${item.type} overlaps ${otherType} at ${key}`).toBe(true);
          }
          occupied.set(key, item.type);
        }
      }
    }
  });

  it('seats at least 13 workstations, each paired with a PC', () => {
    const seats = layoutToSeats(catalog, layout.furniture);
    expect(seats.size).toBeGreaterThanOrEqual(13);

    const pairs = pairWorkstations(catalog, seats, layout.furniture);
    expect(pairs.size).toBeGreaterThanOrEqual(13);

    let workZoneSeats = 0;
    for (const seat of seats.values()) {
      const area = layout.areaTiles?.[seat.seatRow * layout.cols + seat.seatCol] ?? null;
      if (area === 'Lounge') continue;
      workZoneSeats += 1;
      expect(pairs.has(seat.uid), `seat ${seat.uid} in ${String(area)} is unpaired`).toBe(true);
    }
    expect(workZoneSeats).toBeGreaterThanOrEqual(13);
  });

  it('reaches every seat from the lounge through the door gaps', () => {
    const { tileMap, blockedTiles } = walkGrid(catalog, layout);
    let start: { col: number; row: number } | null = null;
    for (let row = 0; row < layout.rows && start === null; row++) {
      for (let col = 0; col < layout.cols; col++) {
        if (layout.areaTiles?.[row * layout.cols + col] !== 'Lounge') continue;
        if (isWalkable(col, row, tileMap, blockedTiles)) {
          start = { col, row };
          break;
        }
      }
    }
    expect(start).not.toBeNull();
    if (!start) return;

    const seats = layoutToSeats(catalog, layout.furniture);
    for (const seat of seats.values()) {
      // The office unblocks a character's own seat tile for its path search.
      const blocked = new Set(blockedTiles);
      blocked.delete(`${seat.seatCol},${seat.seatRow}`);
      const reached = flood(start, tileMap, blocked);
      expect(
        reached.has(`${seat.seatCol},${seat.seatRow}`),
        `seat ${seat.uid} at ${seat.seatCol},${seat.seatRow} unreachable from the lounge`,
      ).toBe(true);
    }
  });
});
