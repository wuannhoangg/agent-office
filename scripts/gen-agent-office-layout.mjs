#!/usr/bin/env node
/**
 * Generates webview-ui/public/assets/default-layout-2.json — the purpose-built
 * default office for agent-office (Brain, Free Pool, Gemini Lab, Haiku Desk,
 * Lounge). Plain Node ESM, zero dependencies, fully deterministic.
 *
 * Edit the ZONES / DOORS tables below and run:
 *   node scripts/gen-agent-office-layout.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ── Grid ─────────────────────────────────────────────────────────────────────

const COLS = 40;
const ROWS = 26;
const LAYOUT_REVISION = 2;
const WALL = 0;
const VOID = 255;

/** The walled building footprint; everything outside it stays VOID. */
const BUILDING = { col0: 1, row0: 1, col1: 38, row1: 23 };

// ── Zone table (edit this) ───────────────────────────────────────────────────
// rect is inclusive. floor is a TileType FLOOR_1..FLOOR_9 (1..9), tileColor is
// the HSBC colorize value baked on every floor tile in the zone, and furniture
// entries are { type, col, row } top-left placements using catalog asset IDs.

const ZONES = [
  {
    label: 'Brain',
    color: '#f5a623',
    rect: { col0: 2, row0: 2, col1: 11, row1: 11 },
    floor: 2,
    tileColor: { h: 30, s: 45, b: -20, c: -10 },
    furniture: [
      // Two bookshelves along the top wall, whiteboard, plant.
      { type: 'BOOKSHELF', col: 2, row: 1 },
      { type: 'BOOKSHELF', col: 4, row: 1 },
      { type: 'WHITEBOARD', col: 8, row: 0 },
      { type: 'PLANT', col: 10, row: 2 },
      // Orchestrator workstation.
      { type: 'DESK_FRONT', col: 4, row: 5 },
      { type: 'PC_FRONT_OFF', col: 5, row: 5 },
      { type: 'CUSHIONED_CHAIR_BACK', col: 5, row: 7 },
    ],
  },
  {
    label: 'Free Pool',
    color: '#4caf50',
    rect: { col0: 13, row0: 2, col1: 37, row1: 11 },
    floor: 1,
    tileColor: { h: 205, s: 25, b: -25, c: -15 },
    furniture: [
      // Two rows of four workstations.
      ...workstationRow([16, 21, 26, 31], 2),
      ...workstationRow([16, 21, 26, 31], 7),
      // Plants at the ends.
      { type: 'PLANT', col: 13, row: 2 },
      { type: 'PLANT_2', col: 36, row: 2 },
      // Paintings on the top wall.
      { type: 'LARGE_PAINTING', col: 16, row: 0 },
      { type: 'SMALL_PAINTING', col: 22, row: 0 },
      { type: 'SMALL_PAINTING_2', col: 27, row: 0 },
      { type: 'LARGE_PAINTING', col: 33, row: 0 },
    ],
  },
  {
    label: 'Gemini Lab',
    color: '#4285f4',
    rect: { col0: 2, row0: 13, col1: 13, row1: 22 },
    floor: 7,
    tileColor: { h: 225, s: 35, b: -25, c: -15 },
    furniture: [
      // Two workstations facing each other across a one-tile aisle.
      { type: 'CUSHIONED_CHAIR_FRONT', col: 5, row: 14 },
      { type: 'DESK_FRONT', col: 4, row: 15 },
      { type: 'PC_BACK', col: 5, row: 15 },
      { type: 'DESK_FRONT', col: 4, row: 18 },
      { type: 'PC_FRONT_OFF', col: 5, row: 18 },
      { type: 'CUSHIONED_CHAIR_BACK', col: 5, row: 20 },
      // Small table and a bookshelf on the wall.
      { type: 'SMALL_TABLE_FRONT', col: 9, row: 14 },
      { type: 'BOOKSHELF', col: 9, row: 12 },
    ],
  },
  {
    label: 'Haiku Desk',
    color: '#ff7043',
    rect: { col0: 15, row0: 13, col1: 24, row1: 22 },
    floor: 4,
    tileColor: { h: 20, s: 45, b: -15, c: -10 },
    furniture: [
      // Two workstations side by side.
      ...workstationRow([16, 21], 15),
    ],
  },
  {
    label: 'Lounge',
    color: '#ab47bc',
    rect: { col0: 26, row0: 13, col1: 37, row1: 22 },
    floor: 5,
    tileColor: { h: 285, s: 28, b: -20, c: -10 },
    furniture: [
      // Sofas around the coffee table, leaving the room open to wander.
      { type: 'SOFA_FRONT', col: 31, row: 16 },
      { type: 'COFFEE_TABLE', col: 31, row: 17 },
      { type: 'COFFEE', col: 32, row: 18 },
      { type: 'SOFA_BACK', col: 31, row: 19 },
      { type: 'SOFA_SIDE', col: 30, row: 17 },
      { type: 'SOFA_SIDE:left', col: 33, row: 17 },
      // Bin, plants, clock and paintings.
      { type: 'BIN', col: 36, row: 21 },
      { type: 'PLANT', col: 36, row: 13 },
      { type: 'PLANT_2', col: 26, row: 21 },
      { type: 'CLOCK', col: 38, row: 15 },
      { type: 'SMALL_PAINTING', col: 38, row: 18 },
      { type: 'SMALL_PAINTING_2', col: 38, row: 21 },
    ],
  },
];

/** 2-tile-wide door gaps punched into the walls between rooms. */
const DOORS = [
  { zone: 'Brain', rect: { col0: 12, row0: 6, col1: 12, row1: 7 } },
  { zone: 'Brain', rect: { col0: 5, row0: 12, col1: 6, row1: 12 } },
  { zone: 'Free Pool', rect: { col0: 19, row0: 12, col1: 20, row1: 12 } },
  { zone: 'Free Pool', rect: { col0: 31, row0: 12, col1: 32, row1: 12 } },
  { zone: 'Gemini Lab', rect: { col0: 14, row0: 15, col1: 14, row1: 16 } },
  { zone: 'Haiku Desk', rect: { col0: 25, row0: 18, col1: 25, row1: 19 } },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

/** A desk + PC + chair-below workstation at each column in `cols`, top row `row`. */
function workstationRow(cols, row) {
  const items = [];
  for (const col of cols) {
    items.push({ type: 'DESK_FRONT', col, row });
    items.push({ type: 'PC_FRONT_OFF', col: col + 1, row });
    items.push({ type: 'CUSHIONED_CHAIR_BACK', col: col + 1, row: row + 2 });
  }
  return items;
}

/** Fill a rectangular region (inclusive) in the parallel tile arrays. */
function fillRect(tiles, tileColors, areaTiles, rect, tile, color, area) {
  for (let row = rect.row0; row <= rect.row1; row++) {
    for (let col = rect.col0; col <= rect.col1; col++) {
      const i = row * COLS + col;
      tiles[i] = tile;
      tileColors[i] = color;
      areaTiles[i] = area;
    }
  }
}

/** Build the whole OfficeLayout object from the tables above. */
function buildLayout() {
  const n = COLS * ROWS;
  const tiles = Array(n).fill(VOID);
  const tileColors = Array(n).fill(null);
  const areaTiles = Array(n).fill(null);

  // Walls: whole building first, then zone floors and door gaps cut through.
  fillRect(tiles, tileColors, areaTiles, BUILDING, WALL, null, null);
  for (const zone of ZONES) {
    fillRect(tiles, tileColors, areaTiles, zone.rect, zone.floor, zone.tileColor, zone.label);
  }
  for (const door of DOORS) {
    const zone = ZONES.find((z) => z.label === door.zone);
    fillRect(tiles, tileColors, areaTiles, door.rect, zone.floor, zone.tileColor, zone.label);
  }

  // Furniture in zone-table order with deterministic uids.
  const furniture = [];
  let index = 0;
  for (const zone of ZONES) {
    for (const item of zone.furniture) {
      index += 1;
      furniture.push({
        uid: `f-2-${String(index).padStart(3, '0')}`,
        type: item.type,
        col: item.col,
        row: item.row,
      });
    }
  }

  return {
    version: 1,
    cols: COLS,
    rows: ROWS,
    layoutRevision: LAYOUT_REVISION,
    tiles,
    tileColors,
    furniture,
    areas: ZONES.map(({ label, color }) => ({ label, color })),
    areaTiles,
  };
}

// ── Deterministic JSON formatting (one grid row per line, like layout-1) ────

/** Format a flat grid array as one JSON row per grid row. */
function formatRows(items) {
  const rows = [];
  for (let row = 0; row < ROWS; row++) {
    const slice = items.slice(row * COLS, (row + 1) * COLS);
    rows.push(`    ${slice.map((v) => JSON.stringify(v)).join(', ')}`);
  }
  return `[\n${rows.join(',\n')}\n  ]`;
}

/** Format a list of objects, one compact object per line. */
function formatObjects(items) {
  if (items.length === 0) return '[]';
  return `[\n${items.map((v) => `    ${JSON.stringify(v)}`).join(',\n')}\n  ]`;
}

/** Serialize the layout in the repo's default-layout JSON conventions. */
function serialize(layout) {
  return `{
  "version": ${layout.version},
  "cols": ${layout.cols},
  "rows": ${layout.rows},
  "layoutRevision": ${layout.layoutRevision},
  "tiles": ${formatRows(layout.tiles)},
  "tileColors": ${formatRows(layout.tileColors)},
  "furniture": ${formatObjects(layout.furniture)},
  "areas": ${formatObjects(layout.areas)},
  "areaTiles": ${formatRows(layout.areaTiles)}
}
`;
}

// ── Write ────────────────────────────────────────────────────────────────────

const scriptDir = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(scriptDir, '..', 'webview-ui', 'public', 'assets', 'default-layout-2.json');
const layout = buildLayout();
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, serialize(layout), 'utf-8');
console.log(
  `Wrote ${outPath} (${layout.cols}x${layout.rows}, ${layout.furniture.length} furniture items)`,
);
