import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  Cell,
  CellLock,
  DirectionalGate,
  GateDirection,
  NumberlinkIssue,
  Validation,
  WrapMode,
} from './numberlink-types';

export type NotationItem = { readonly kind: string; readonly cell: Cell };

export type NumberlinkRecord =
  | { readonly kind: 'hex' }
  | { readonly kind: 'wrap'; readonly value: WrapMode }
  | { readonly kind: 'holes'; readonly cells: readonly Cell[] }
  | {
      readonly kind: 'walls';
      readonly links: readonly (readonly [Cell, Cell])[];
    }
  | { readonly kind: 'bridge'; readonly cells: readonly Cell[] }
  | { readonly kind: 'lock'; readonly locks: readonly CellLock[] }
  | { readonly kind: 'gate'; readonly gates: readonly DirectionalGate[] }
  | { readonly kind: 'cover'; readonly value: 'pairs' }
  | { readonly kind: 'item'; readonly items: readonly NotationItem[] }
  | { readonly kind: 'players'; readonly count: number }
  | {
      readonly kind: 'teleport';
      readonly links: readonly (readonly [Cell, Cell])[];
    }
  | { readonly kind: 'unknown'; readonly tag: string; readonly value: string };

export type RecordBoard = {
  readonly width: number;
  readonly height: number;
  readonly endpoints: ReadonlySet<string>;
};

const TAG = /^[a-z][a-z0-9.-]{0,31}$/;
const VALUE = /^[A-Za-z0-9@.,:+_~-]{1,256}$/;
const CELL = /^([A-T])([1-9]|1[0-9]|20)$/;
const KIND = /^[a-z]{1,12}$/;

function refuse(message: string): { valid: false; issues: NumberlinkIssue[] } {
  return { valid: false, issues: [{ code: 'notation_record', message }] };
}

export function recordTag(record: NumberlinkRecord): string {
  return record.kind === 'unknown' ? record.tag : record.kind;
}

export function formatNotationCell(cell: Cell): string {
  return `${String.fromCharCode(65 + cell.x)}${cell.y + 1}`;
}

function parseCell(text: string, board: RecordBoard): Cell | null {
  const match = CELL.exec(text);
  if (match === null) return null;
  const cell = {
    x: present(match[1], 'match[1]').charCodeAt(0) - 65,
    y: Number(match[2]) - 1,
  };
  return cell.x < board.width && cell.y < board.height ? cell : null;
}

function freeCells(
  tag: string,
  texts: readonly string[],
  board: RecordBoard
): Validation<Cell[]> {
  const cells: Cell[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    const cell = parseCell(text, board);
    if (cell === null)
      return refuse(`${tag}: ${text} is not a cell on this board.`);
    const key = `${cell.x},${cell.y}`;
    if (seen.has(key) || board.endpoints.has(key))
      return refuse(`${tag}: ${text} is already used by an endpoint or entry.`);
    seen.add(key);
    cells.push(cell);
  }
  return { valid: true, value: cells };
}

function parseCover(value: string): Validation<NumberlinkRecord> {
  if (value === 'pairs')
    return { valid: true, value: { kind: 'cover', value: 'pairs' } };
  return refuse(
    value === 'all'
      ? 'cover: leave out cover=all, because covering every cell is the default.'
      : `cover: use cover=pairs, not cover=${value}.`
  );
}

function parsePlayers(value: string): Validation<NumberlinkRecord> {
  const count = /^[2-4]$/.test(value) ? Number(value) : 0;
  return count === 0
    ? refuse('players: write a player count from 2 to 4.')
    : { valid: true, value: { kind: 'players', count } };
}

function parseItems(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const entries = value.split(',').map((entry) => entry.split('@'));
  if (
    entries.some(
      (entry) => entry.length !== 2 || !KIND.test(present(entry[0], 'entry[0]'))
    )
  )
    return refuse('item: write each item as kind@cell, such as key@C3.');
  const cells = freeCells(
    'item',
    entries.map((entry) => present(entry[1], 'entry[1]')),
    board
  );
  if (!cells.valid) return cells;
  const items = cells.value.map((cell, index) => ({
    kind: present(
      present(entries[index], 'entries[index]')[0],
      'entries[index]![0]'
    ),
    cell,
  }));
  return { valid: true, value: { kind: 'item', items } };
}

function parseTeleports(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const texts = value.split(',');
  if (texts.length % 2 !== 0)
    return refuse(
      'teleport: list linked cells two by two, such as teleport=C3,F3.'
    );
  const cells = freeCells('teleport', texts, board);
  if (!cells.valid) return cells;
  const pairCount = texts.length / 2;
  assert.inRange(pairCount, 0, 200, 'teleport pair count exceeds bound');
  const links = Array.from(
    { length: pairCount },
    (_, index) =>
      [
        present(cells.value[index * 2], 'cells.value[index * 2]'),
        present(cells.value[index * 2 + 1], 'cells.value[index * 2 + 1]'),
      ] as const
  );
  return { valid: true, value: { kind: 'teleport', links } };
}

function parseBridge(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const cells = freeCells('bridge', value.split(','), board);
  return cells.valid
    ? { valid: true, value: { kind: 'bridge', cells: cells.value } }
    : cells;
}

function parseWalls(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const links: [Cell, Cell][] = [];
  for (const edge of value.split(',')) {
    const cells = edge.split('-').map((text) => parseCell(text, board));
    if (cells.length !== 2 || !cells[0] || !cells[1])
      return refuse('Write each wall as two neighboring cells, such as A1-B1.');
    links.push([cells[0], cells[1]]);
  }
  return { valid: true, value: { kind: 'walls', links } };
}

const PAIR_LETTER_TOKEN = /^[A-Za-z]$/;

function parseGateDirection(value: string): GateDirection | null {
  if (value === 'n' || value === 'e' || value === 's' || value === 'w')
    return value;
  return null;
}

function parseLocks(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const entries = value.split(',').map((entry) => entry.split('@'));
  if (
    entries.some(
      (entry) =>
        entry.length !== 2 ||
        !PAIR_LETTER_TOKEN.test(present(entry[0], 'entry[0]'))
    )
  )
    return refuse('lock: write each waypoint as pair@cell, such as A@B2.');
  const cells = freeCells(
    'lock',
    entries.map((entry) => present(entry[1], 'entry[1]')),
    board
  );
  if (!cells.valid) return cells;
  const locks = cells.value.map((cell, index) => ({
    cell,
    pairId: present(present(entries[index], 'entries[index]')[0], 'pairId'),
  }));
  return { valid: true, value: { kind: 'lock', locks } };
}

function parseGates(
  value: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const entries = value.split(',').map((entry) => entry.split(':'));
  const directions = entries.map((entry) =>
    entry.length === 2
      ? parseGateDirection(present(entry[1], 'entry[1]'))
      : null
  );
  if (directions.some((dir) => dir === null))
    return refuse(
      'gate: write each gate as cell:dir (n, e, s or w), such as B2:e.'
    );
  const cells = freeCells(
    'gate',
    entries.map((entry) => present(entry[0], 'entry[0]')),
    board
  );
  if (!cells.valid) return cells;
  const gates = cells.value.map((cell, index) => ({
    cell,
    direction: present(directions[index], 'direction'),
  }));
  return { valid: true, value: { kind: 'gate', gates } };
}

function parseWrap(value: string): Validation<NumberlinkRecord> {
  if (value === 'x' || value === 'y' || value === 'xy')
    return { valid: true, value: { kind: 'wrap', value } };
  return refuse(`wrap: use wrap=x, wrap=y or wrap=xy, not wrap=${value}.`);
}

type RecordParser = (
  value: string,
  board: RecordBoard
) => Validation<NumberlinkRecord>;

const RECORD_PARSERS: ReadonlyMap<string, RecordParser> = new Map<
  string,
  RecordParser
>([
  [
    'hex',
    (value) =>
      value === '1'
        ? { valid: true, value: { kind: 'hex' } }
        : refuse('Use hex=1 for a hexagonal grid.'),
  ],
  ['wrap', parseWrap],
  [
    'holes',
    (value, board) => {
      const cells = freeCells('holes', value.split(','), board);
      return cells.valid
        ? { valid: true, value: { kind: 'holes', cells: cells.value } }
        : cells;
    },
  ],
  ['walls', parseWalls],
  ['cover', parseCover],
  ['players', parsePlayers],
  ['item', parseItems],
  ['teleport', parseTeleports],
  ['bridge', parseBridge],
  ['lock', parseLocks],
  ['gate', parseGates],
]);

function parseRecord(
  text: string,
  board: RecordBoard
): Validation<NumberlinkRecord> {
  const split = text.indexOf('=');
  const tag = split < 0 ? text : text.slice(0, split);
  const value = split < 0 ? '' : text.slice(split + 1);
  if (!TAG.test(tag) || !VALUE.test(value))
    return refuse(
      `Write each record as name=value, a lower-case name and a value of letters, digits and @ . , : + _ ~ -: ${text.slice(0, 40)}`
    );
  const parser = RECORD_PARSERS.get(tag);
  if (parser === undefined)
    return { valid: true, value: { kind: 'unknown', tag, value } };
  return parser(value, board);
}

export function parseNotationRecords(
  texts: readonly string[],
  board: RecordBoard
): Validation<NumberlinkRecord[]> {
  if (texts.length > 16) return refuse('Use at most 16 records.');
  const records: NumberlinkRecord[] = [];
  for (const text of texts) {
    const parsed = parseRecord(text, board);
    if (!parsed.valid) return parsed;
    const tag = recordTag(parsed.value);
    if (records.some((record) => recordTag(record) === tag))
      return refuse(`Give the ${tag} record once.`);
    records.push(parsed.value);
  }
  return {
    valid: true,
    value: records.sort((a, b) => (recordTag(a) < recordTag(b) ? -1 : 1)),
  };
}

function recordValue(record: NumberlinkRecord): string {
  if (record.kind === 'cover' || record.kind === 'wrap') return record.value;
  if (record.kind === 'players') return String(record.count);
  if (record.kind === 'unknown') return record.value;
  if (record.kind === 'hex') return '1';
  if (record.kind === 'walls')
    return record.links
      .map((link) => link.map(formatNotationCell).join('-'))
      .join(',');
  if (record.kind === 'bridge' || record.kind === 'holes')
    return record.cells.map(formatNotationCell).join(',');
  if (record.kind === 'teleport')
    return record.links.flat().map(formatNotationCell).join(',');
  return markerValue(record);
}
function markerValue(
  record: Extract<NumberlinkRecord, { kind: 'lock' | 'gate' | 'item' }>
): string {
  if (record.kind === 'lock')
    return record.locks
      .map((lock) => `${lock.pairId}@${formatNotationCell(lock.cell)}`)
      .join(',');
  if (record.kind === 'gate')
    return record.gates
      .map((gate) => `${formatNotationCell(gate.cell)}:${gate.direction}`)
      .join(',');
  return record.items
    .map((item) => `${item.kind}@${formatNotationCell(item.cell)}`)
    .join(',');
}

export function formatNotationRecord(record: NumberlinkRecord): string {
  return `${recordTag(record)}=${recordValue(record)}`;
}
