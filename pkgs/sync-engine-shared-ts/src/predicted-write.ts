import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { RunResult } from '@pkgs/sql-client-root-shared-ts/interface';
import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryRow } from './v2';

const PREDICTED_SLOT = Symbol.for(
  '@pkgs/sync-engine-shared-ts/predicted-write-slot'
);

export class LocalWriteReplay extends Error {
  constructor() {
    super('local write replay');
    this.name = 'LocalWriteReplay';
    assert.equals(
      this.name,
      'LocalWriteReplay',
      'local write replay error name must be initialized'
    );
  }
}

export type PredictedWriteSlot = {
  posted: boolean;
  real: QueryRow[] | null;
  readonly ready: Promise<QueryRow[]>;
  readonly resolveReady: (rows: QueryRow[]) => void;
  readonly follows: Array<(rows: readonly QueryRow[]) => void>;
};

type Quote = "'" | '"' | null;

type PredictedCapture = {
  touch(table: string): void;
  addIds(table: string, rows: readonly QueryRow[]): void;
  addImages(table: string, rows: readonly QueryRow[]): void;
};

type PredictedQuery<T extends QueryRow> = {
  readonly rows: T[];
  readonly sent: Sql<unknown>;
  readonly fullReturning: boolean;
  readonly table: string;
  readonly capture: PredictedCapture;
  readonly allowUntrackedIds?: boolean;
};

type InsertItem =
  | { readonly kind: 'placeholder'; readonly index: number }
  | { readonly kind: 'expr' };

type Scan = {
  index: number;
  placeholder: number;
  itemStart: number;
  depth: number;
  quote: Quote;
  closed: boolean;
  items: InsertItem[];
};

type PlaceholderStep = {
  readonly quote: Quote;
  readonly skip: boolean;
  readonly count: boolean;
};

export function createPredictedWriteSlot(): PredictedWriteSlot {
  const ready = Promise.withResolvers<QueryRow[]>();
  return {
    posted: false,
    real: null,
    ready: ready.promise,
    resolveReady: ready.resolve,
    follows: [],
  };
}

export function predictedWriteRows<T extends QueryRow = QueryRow>(
  slot: PredictedWriteSlot
): T[] {
  const empty: T[] = [];
  return new Proxy(empty, {
    has(target, prop) {
      if (slot.real !== null) return Reflect.has(slot.real, prop);
      if (rejectsPredictedRead(prop)) throw new LocalWriteReplay();
      return Reflect.has(target, prop);
    },
    get(target, prop, receiver) {
      if (prop === PREDICTED_SLOT) return slot;
      if (slot.real !== null) return Reflect.get(slot.real, prop, receiver);
      if (rejectsPredictedRead(prop)) throw new LocalWriteReplay();
      return Reflect.get(target, prop, receiver);
    },
  });
}

export function changesOf(rows: readonly QueryRow[]): RunResult {
  return {
    get changes() {
      return rows.length;
    },
    lastInsertRowid: 0,
  };
}

export function settlePredictedQuery<T extends QueryRow>(
  input: PredictedQuery<T>
): Promise<T[]> {
  const slot = readPredictedSlot(input.rows);
  if (slot === null) {
    recordRows(input.capture, input.table, input.fullReturning, input.rows);
    return Promise.resolve(input.rows);
  }
  return settleSlot(input, slot);
}

function rejectsPredictedRead(prop: string | symbol): boolean {
  if (prop === 'length' || prop === Symbol.iterator) return true;
  return typeof prop === 'string' && /^\d+$/.test(prop);
}

function isPredictedWriteSlot(value: unknown): value is PredictedWriteSlot {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'posted' in value &&
    'ready' in value &&
    'follows' in value &&
    'resolveReady' in value
  );
}

function readPredictedSlot(rows: object): PredictedWriteSlot | null {
  const slot: unknown = Reflect.get(rows, PREDICTED_SLOT);
  return isPredictedWriteSlot(slot) ? slot : null;
}

function recordRows(
  capture: PredictedCapture,
  table: string,
  fullReturning: boolean,
  rows: readonly QueryRow[]
): void {
  if (rows.length === 0) return;
  if (fullReturning) capture.addImages(table, rows);
  else capture.addIds(table, rows);
}

function settleSlot<T extends QueryRow>(
  input: PredictedQuery<T>,
  slot: PredictedWriteSlot
): Promise<T[]> {
  if (slot.real !== null) {
    recordRows(input.capture, input.table, input.fullReturning, slot.real);
    return Promise.resolve(adoptPredictedRows<T>(slot.real));
  }
  const ids = extractWrittenIds(input.sent);
  if (ids !== null) {
    input.capture.addIds(input.table, ids);
    followImages(input, slot);
    return Promise.resolve(input.rows);
  }
  if (input.allowUntrackedIds === true) {
    input.capture.touch(input.table);
    followCapturedRows(input, slot);
    return Promise.resolve(input.rows);
  }
  if (!slot.posted) return Promise.reject(new LocalWriteReplay());
  return slot.ready.then((real) => {
    recordRows(input.capture, input.table, input.fullReturning, real);
    return adoptPredictedRows<T>(real);
  });
}

function followCapturedRows<T extends QueryRow>(
  input: PredictedQuery<T>,
  slot: PredictedWriteSlot
): void {
  slot.follows.push((realRows) => {
    recordRows(input.capture, input.table, input.fullReturning, realRows);
  });
}

function followImages<T extends QueryRow>(
  input: PredictedQuery<T>,
  slot: PredictedWriteSlot
): void {
  slot.follows.push((realRows) => {
    if (!input.fullReturning || realRows.length === 0) return;
    input.capture.addImages(input.table, realRows);
  });
}

function isQueryRow<T extends QueryRow>(row: QueryRow): row is T {
  return typeof row === 'object';
}

function adoptPredictedRows<T extends QueryRow>(
  rows: readonly QueryRow[]
): T[] {
  const adopted: T[] = [];
  for (const row of rows) {
    if (isQueryRow<T>(row)) adopted.push(row);
  }
  return adopted;
}

function stepPlaceholder(
  quote: Quote,
  ch: string,
  next: string | undefined
): PlaceholderStep {
  if (quote !== null) return stepInsideQuote(quote, ch, next);
  if (ch === "'" || ch === '"') return { quote: ch, skip: false, count: false };
  if (ch === '?') return { quote: null, skip: false, count: true };
  return { quote: null, skip: false, count: false };
}

function stepInsideQuote(
  quote: Quote,
  ch: string,
  next: string | undefined
): PlaceholderStep {
  if (ch === quote && next === quote)
    return { quote, skip: true, count: false };
  if (ch === quote) return { quote: null, skip: false, count: false };
  return { quote, skip: false, count: false };
}

function countPlaceholders(text: string, from: number, to: number): number {
  let count = 0;
  let quote: Quote = null;
  let skip = false;
  const start = Math.max(from, 0);
  const end = Math.min(Math.max(to, 0), text.length);
  for (let index = start; index < end; index += 1) {
    if (skip) {
      skip = false;
      continue;
    }
    const ch = text[index];
    if (ch === undefined) break;
    const stepped = stepPlaceholder(quote, ch, text[index + 1]);
    quote = stepped.quote;
    skip = stepped.skip;
    if (stepped.count) count += 1;
  }
  return count;
}

function classifyInsertItem(
  text: string,
  placeholderAtStart: number
): { readonly item: InsertItem; readonly next: number } {
  const questions = countPlaceholders(text, 0, text.length);
  if (text.trim() === '?') {
    return {
      item: { kind: 'placeholder', index: placeholderAtStart },
      next: placeholderAtStart + 1,
    };
  }
  return { item: { kind: 'expr' }, next: placeholderAtStart + questions };
}

function createScan(start: number, placeholderStart: number): Scan {
  return {
    index: start,
    placeholder: placeholderStart,
    itemStart: start,
    depth: 0,
    quote: null,
    closed: false,
    items: [],
  };
}

function scanQuoted(text: string, scan: Scan): void {
  const ch = text[scan.index];
  const next = text[scan.index + 1];
  scan.index += 1;
  if (ch !== scan.quote) return;
  if (next === scan.quote) {
    scan.index += 1;
    return;
  }
  scan.quote = null;
}

function closeItem(text: string, scan: Scan, ch: string): void {
  const classified = classifyInsertItem(
    text.slice(scan.itemStart, scan.index),
    scan.placeholder
  );
  scan.items.push(classified.item);
  scan.placeholder = classified.next;
  scan.index += 1;
  if (ch === ')') {
    scan.closed = true;
    return;
  }
  scan.itemStart = scan.index;
}

function closesTupleItem(ch: string, depth: number): boolean {
  return depth === 0 && (ch === ',' || ch === ')');
}

function scanPlain(text: string, scan: Scan): void {
  const ch = text[scan.index];
  if (ch === undefined) return;
  if (ch === "'" || ch === '"') {
    scan.quote = ch;
    scan.index += 1;
    return;
  }
  if (ch === '(') {
    scan.depth += 1;
    scan.index += 1;
    return;
  }
  if (ch === ')' && scan.depth > 0) {
    scan.depth -= 1;
    scan.index += 1;
    return;
  }
  if (closesTupleItem(ch, scan.depth)) {
    closeItem(text, scan, ch);
    return;
  }
  scan.index += 1;
}

function tupleOpen(scan: Scan, limit: number, step: number): boolean {
  return step < limit && scan.index < limit && !scan.closed;
}

function readTuple(
  text: string,
  start: number,
  placeholderStart: number
): {
  readonly items: InsertItem[];
  readonly next: number;
  readonly placeholder: number;
} | null {
  const scan = createScan(start, placeholderStart);
  const limit = text.length;
  for (let step = 0; step < limit; step += 1) {
    if (!tupleOpen(scan, limit, step)) break;
    if (scan.quote !== null) scanQuoted(text, scan);
    else scanPlain(text, scan);
  }
  if (!scan.closed || scan.quote !== null) return null;
  return {
    items: scan.items,
    next: scan.index,
    placeholder: scan.placeholder,
  };
}

function skipSeparators(text: string, start: number): number {
  let cursor = start;
  const limit = text.length;
  for (let step = 0; step < limit && cursor < limit; step += 1) {
    const ch = text[cursor];
    if (ch === undefined || !/[\s,]/.test(ch)) return cursor;
    cursor += 1;
  }
  return cursor;
}

function parseInsertTuples(text: string, start: number): InsertItem[][] | null {
  const tuples: InsertItem[][] = [];
  let index = start;
  let placeholder = countPlaceholders(text, 0, start);
  const limit = text.length;
  for (let step = 0; step < limit && index < limit; step += 1) {
    index = skipSeparators(text, index);
    if (text[index] !== '(') break;
    const tuple = readTuple(text, index + 1, placeholder);
    if (tuple === null) return null;
    tuples.push(tuple.items);
    index = tuple.next;
    placeholder = tuple.placeholder;
  }
  return tuples.length === 0 ? null : tuples;
}

const INSERT_VALUES_HEAD =
  /^INSERT\s+(?:OR\s+\w+\s+)?INTO\s+(?:"[a-zA-Z_][a-zA-Z0-9_]*"|[a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^()]*)\)\s*VALUES\b/i;

function boundId(query: Sql<unknown>, index: number): QueryRow | null {
  const value = query.values[index];
  if (typeof value !== 'string' || value.length === 0) return null;
  return { id: value };
}

function idColumnIndex(columnList: string): number {
  const columns = columnList
    .split(',')
    .map((column) => column.trim().replaceAll('"', ''));
  return columns.findIndex((column) => column.toLowerCase() === 'id');
}

function idsFromTuples(
  query: Sql<unknown>,
  tuples: readonly InsertItem[][],
  idIndex: number
): QueryRow[] | null {
  const ids: QueryRow[] = [];
  for (const tuple of tuples) {
    const item = tuple[idIndex];
    if (item === undefined || item.kind !== 'placeholder') return null;
    const id = boundId(query, item.index);
    if (id === null) return null;
    ids.push(id);
  }
  return ids.length === 0 ? null : ids;
}

function extractInsertIds(query: Sql<unknown>): QueryRow[] | null {
  const text = query.sql.trimStart();
  const match = INSERT_VALUES_HEAD.exec(text);
  const columnList = match?.[1];
  if (match === null || columnList === undefined) return null;
  const idIndex = idColumnIndex(columnList);
  if (idIndex < 0) return null;
  const tuples = parseInsertTuples(text, match.index + match[0].length);
  if (tuples === null) return null;
  return idsFromTuples(query, tuples, idIndex);
}

function extractWhereId(query: Sql<unknown>): QueryRow[] | null {
  const text = query.sql.trimStart();
  const where = /\bWHERE\b/i.exec(text);
  if (where === null) return null;
  const rest = text.slice(where.index);
  const idEq = /\bid\s*=\s*\?/i.exec(rest);
  if (idEq === null) return null;
  const matched = idEq[0];
  const mark = matched.lastIndexOf('?');
  if (mark < 0) return null;
  const id = boundId(
    query,
    countPlaceholders(text, 0, where.index + idEq.index + mark)
  );
  return id === null ? null : [id];
}

function extractWrittenIds(query: Sql<unknown>): QueryRow[] | null {
  const text = query.sql.trimStart();
  if (/^INSERT\b/i.test(text)) return extractInsertIds(query);
  if (/^(?:UPDATE|DELETE)\b/i.test(text)) return extractWhereId(query);
  return null;
}

type Seal = (tx: object, pending?: Promise<unknown>) => void;
type TableWrittenListener = (table: string) => void;

const SEALS = new WeakMap<object, Seal>();
const TABLES = new WeakMap<object, Set<string>>();
const TABLE_LISTENERS = new WeakMap<object, TableWrittenListener>();

export function bindSaveWaveSeal(tx: object, seal: Seal): void {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return;
  SEALS.set(scope, seal);
}

export function bindSaveWaveTableListener(
  tx: object,
  listener: TableWrittenListener
): void {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return;
  TABLE_LISTENERS.set(scope, listener);
}

export function noteSaveWaveTable(tx: object, table: string): void {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return;
  const existing = TABLES.get(scope);
  if (existing === undefined) TABLES.set(scope, new Set([table]));
  else existing.add(table);
  TABLE_LISTENERS.get(scope)?.(table);
}

export function saveWaveTables(tx: object): readonly string[] {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return [];
  return [...(TABLES.get(scope) ?? [])];
}

export function finishWriteWave<T>(
  tx: object,
  pending: Promise<T>
): Promise<T> {
  const scope = getRequestReadScope(tx);
  if (scope !== undefined) SEALS.get(scope)?.(tx, pending);
  return pending;
}
