import { membership } from './listing-policy';
export type Group<T> = {
  readonly key: string;
  readonly dateLabel: string;
  readonly clusters: readonly T[];
};

import type { TimelinePlace } from '@pkgs/ui-root-client-ts/list';

type Day = {
  readonly kind: 'day';
  readonly key: string;
  readonly label: string;
  readonly leading: boolean;
};
type Entry<T> = {
  readonly kind: 'entry';
  readonly key: string;
  readonly item: T;
  readonly place: TimelinePlace;
};
export type RecordRow<T> = Day | Entry<T>;
export function historyRows<T>(
  days: readonly Group<T>[],
  getId: (item: T) => string
): readonly RecordRow<T>[] {
  const rows: RecordRow<T>[] = [];
  days.forEach((day, dayIndex) => {
    rows.push({
      kind: 'day',
      key: 'day:' + day.key,
      label: day.dateLabel,
      leading: dayIndex === 0,
    });
    day.clusters.forEach((item, index) => {
      rows.push({
        kind: 'entry',
        key: 'entry:' + day.key + ':' + getId(item),
        item,
        place: membership({
          before: index > 0,
          after: index + 1 < day.clusters.length,
        }),
      });
    });
  });
  return rows;
}
function rowSignature<T>(row: RecordRow<T>): string {
  return JSON.stringify(row);
}

export function createRowReuse<T>(): (
  rows: readonly RecordRow<T>[]
) => readonly RecordRow<T>[] {
  let previous = new Map<
    string,
    { readonly signature: string; readonly row: RecordRow<T> }
  >();
  return (rows) => {
    const next = new Map<
      string,
      { readonly signature: string; readonly row: RecordRow<T> }
    >();
    const reused = rows.map((row) => {
      const signature = rowSignature(row);
      const before = previous.get(row.key);
      const kept =
        before !== undefined && before.signature === signature
          ? before.row
          : row;
      next.set(row.key, { signature, row: kept });
      return kept;
    });
    previous = next;
    return reused;
  };
}

export function recordPlan(source: 'person' | 'space') {
  return source === 'space'
    ? ({ density: 'compact', first: 36, day: 36, entry: 40 } as const)
    : ({ density: 'comfortable', first: 28, day: 48, entry: 96 } as const);
}
