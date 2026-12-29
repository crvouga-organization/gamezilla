import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { isEqual } from '@platform/equal-shared/is-equal';
import type { WatchPatch } from '@platform/sql-client-shared/interface';

const PAGE_SIZE = 128;
type Row = Record<string, unknown>;

function sameField(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++)
      if (!Object.is(a[i], b[i])) return isEqual(a, b);
    return true;
  }
  return isEqual(a, b);
}

function sameColumn(a: unknown, b: unknown) {
  if (!isRow(a) || !isRow(b)) return sameField(a, b);
  if (
    Object.getPrototypeOf(a) !== Object.prototype ||
    Object.getPrototypeOf(b) !== Object.prototype
  )
    return isEqual(a, b);
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    if (
      !Object.prototype.propertyIsEnumerable.call(b, key) ||
      !sameField(a[key], b[key])
    )
      return false;
  }
  return true;
}

function sameRow(
  previous: Record<string, unknown>,
  next: Record<string, unknown>
): boolean {
  if (previous === next) return true;
  if (
    Object.getPrototypeOf(previous) !== Object.prototype ||
    Object.getPrototypeOf(next) !== Object.prototype
  )
    return isEqual(previous, next);
  const keys = Object.keys(previous);
  const nextKeys = Object.keys(next);
  if (keys.length !== nextKeys.length) return false;
  for (const [i, key] of keys.entries()) {
    if (key !== nextKeys[i]) return isEqual(previous, next);
    const left = previous[key];
    const right = next[key];
    if (Object.is(left, right)) continue;
    if (!sameColumn(left, right)) return false;
  }
  return true;
}

function isRow<T extends Row>(value: unknown): value is T {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRows<T extends Row>(value: unknown): value is T[] {
  if (!Array.isArray(value)) return false;
  for (const row of value) if (!isRow(row)) return false;
  return true;
}

function validPatch<T extends Row>(
  value: unknown,
  base: string | null,
  previous: number
): value is WatchPatch<T> {
  return (
    base !== null &&
    isRow(value) &&
    value['base'] === base &&
    typeof value['length'] === 'number' &&
    Number.isSafeInteger(value['length']) &&
    value['length'] >= 0 &&
    Array.isArray(value['changes']) &&
    validChanges(value['changes'], previous, value['length'])
  );
}

function validChange(
  change: unknown,
  previous: number
): change is WatchPatch['changes'][number] {
  if (
    !Array.isArray(change) ||
    change.length !== 2 ||
    !Number.isSafeInteger(change[0])
  )
    return false;
  const source: unknown = change[1];
  if (typeof source !== 'number') return isRow(source);
  return Number.isSafeInteger(source) && source >= 0 && source < previous;
}

function validChanges(
  changes: readonly unknown[],
  previous: number,
  length: number
): boolean {
  let last = -1;
  let end = previous;
  for (const change of changes) {
    if (!validChange(change, previous)) return false;
    const index = change[0];
    if (index <= last || index >= length || index > end) return false;
    if (index === end) end++;
    last = index;
  }
  return end >= length;
}

function prependedRows<T extends Row>({
  length,
  changes,
}: WatchPatch<T>): T[] | null {
  if (length <= PAGE_SIZE || changes.length !== length) return null;
  const prefix: T[] = [];
  for (const [index, change] of changes) {
    if (typeof change === 'number') {
      if (change !== index - prefix.length) return null;
    } else if (index === prefix.length && index < PAGE_SIZE) {
      prefix.push(change);
    } else return null;
  }
  return prefix.length > 0 ? prefix : null;
}

function splitPages<T>(rows: readonly T[]): readonly (readonly T[])[] {
  if (rows.length <= PAGE_SIZE) return [rows];
  const pages: T[][] = [];
  const count = Math.ceil(rows.length / PAGE_SIZE);
  for (let index = 0; index < count; index++) {
    const start = index * PAGE_SIZE;
    pages.push(rows.slice(start, start + PAGE_SIZE));
  }
  return pages;
}

export function flattenPages<T>(
  pages: readonly (readonly T[])[]
): readonly T[] {
  if (pages.length <= 1) return pages[0] ?? [];
  const empty: T[] = [];
  return empty.concat(...pages);
}

export class WatchRows<T extends Row> {
  private readonly firstSize: number;

  private constructor(
    readonly pages: readonly (readonly T[])[],
    readonly length: number,
    private flat?: readonly T[]
  ) {
    this.firstSize =
      pages.length <= 1
        ? PAGE_SIZE
        : present(pages[0], 'SQL watch head').length;
  }

  static initial<T extends Row>(
    rows: readonly T[] | WatchRows<T>
  ): WatchRows<T> {
    if (rows instanceof WatchRows) return rows;
    if (!isRows<T>(rows)) throw new TypeError('Expected SQL watch rows');
    return new WatchRows(splitPages(rows), rows.length, rows);
  }

  array(): readonly T[] {
    if (this.flat !== undefined) return this.flat;
    const rows = flattenPages(this.pages);
    assert.equals(
      rows.length,
      this.length,
      'SQL watch pages must cover the full result'
    );
    this.flat = rows;
    return rows;
  }

  private page(index: number): number {
    return index < this.firstSize
      ? 0
      : 1 + Math.floor((index - this.firstSize) / PAGE_SIZE);
  }

  private slot(index: number): number {
    return index < this.firstSize
      ? index
      : (index - this.firstSize) % PAGE_SIZE;
  }

  private at(index: number): T | undefined {
    return this.pages[this.page(index)]?.[this.slot(index)];
  }

  private resize(length: number): (readonly T[])[] {
    if (length === 0) return [];
    const last = this.page(length - 1);
    const pages = this.pages.slice(0, last + 1);
    if (length < this.length) {
      const page = present(pages[last], 'final SQL watch page');
      const keep = this.slot(length - 1) + 1;
      if (keep < page.length) pages[last] = page.slice(0, keep);
    }
    return pages;
  }

  private prepend(prefix: readonly T[], length: number): WatchRows<T> {
    const pages = this.resize(length - prefix.length);
    const first = present(pages[0], 'shifted SQL watch head');
    if (first.length === PAGE_SIZE) {
      pages.unshift(prefix);
    } else {
      const head = prefix.concat(first);
      pages[0] = head.slice(-PAGE_SIZE);
      if (head.length > PAGE_SIZE) pages.unshift(head.slice(0, -PAGE_SIZE));
    }
    return new WatchRows(pages, length);
  }

  replace(rows: unknown): WatchRows<T> | null {
    if (!isRows<T>(rows)) return null;
    if (this.length === 0)
      return rows.length === 0
        ? this
        : new WatchRows(splitPages(rows), rows.length, rows);
    return this.update(rows.length, rows.entries());
  }

  private changedRow(index: number, change: T | number): T | undefined {
    if (typeof change === 'number') {
      return change === index
        ? undefined
        : present(this.at(change), 'validated SQL watch move');
    }
    const previous = this.at(index);
    return previous !== undefined && sameRow(previous, change)
      ? undefined
      : change;
  }

  private update(
    length: number,
    changes: Iterable<readonly [number, T | number]>
  ): WatchRows<T> {
    let pages = length === this.length ? undefined : this.resize(length);
    let writing: T[] | undefined;
    for (const [index, change] of changes) {
      const row = this.changedRow(index, change);
      if (row === undefined) continue;
      pages ??= this.pages.slice();
      const page = this.page(index);
      if (!writing || writing !== pages[page]) {
        writing = pages[page]?.slice() ?? [];
        pages[page] = writing;
      }
      writing[this.slot(index)] = row;
    }
    if (!pages) return this;
    return new WatchRows(pages, length);
  }

  patch(base: string | null, value: unknown): WatchRows<T> | null {
    if (!validPatch<T>(value, base, this.length)) return null;
    const { length, changes } = value;
    if (length === this.length && changes.length === 0) return this;
    const prefix = prependedRows(value);
    return prefix ? this.prepend(prefix, length) : this.update(length, changes);
  }
}
