import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import { APP } from '@product/app-shell-shared/app-subs';
import type { Row } from '@product/command-contents-harness/database';
import type { Answer } from '@product/command-contents-harness/phones';
import type { Fields } from '@product/product-server-harness/commands';
import { fieldsOf } from '@product/product-server-harness/commands';
import { onThePhone } from '@product/product-server-harness/surroundings';
import type { Rows } from './news';
import { DECIDED_BY_THE_DEVICE } from './news';
import type { Asked } from './questions';

export type Reply = {
  readonly status: string;
  readonly content: string | null;
  readonly tables: Rows;
  readonly sources: readonly string[] | null;
  readonly proof: Fields;
};

export const NO_REPLY: Reply = {
  status: '',
  content: null,
  tables: {},
  sources: null,
  proof: {},
};

function rowsIn(value: unknown): Rows {
  return Object.fromEntries(
    Object.entries(fieldsOf(value ?? {})).map(([table, rows]) => [
      table,
      Array.isArray(rows) ? rows.map(fieldsOf) : [],
    ])
  );
}

const textsIn = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.map(String) : [];

const inAnyOrder = (tables: Rows): string =>
  canonicalJson(
    Object.entries(tables).map(([table, rows]) => [
      table,
      rows.map(canonicalJson).sort(),
    ])
  );

export function replyFrom(value: unknown): Reply {
  const response = fieldsOf(value);
  const { status, hash, stamp, checkpoint, result } = response;
  const tables = rowsIn(response['tables']);
  const content =
    result === undefined
      ? inAnyOrder(tables)
      : canonicalJson(fieldsOf(result)['value']);
  return {
    status: String(status),
    content: status === 'ok' ? content : null,
    tables,
    sources: result === undefined ? null : textsIn(fieldsOf(result)['sources']),
    proof: {
      ...(hash === undefined ? {} : { lastHash: hash }),
      ...(checkpoint === undefined ? {} : { checkpoint }),
      ...(stamp === undefined ? {} : { stamp }),
    },
  };
}

export function repliesIn(
  answer: Answer | null,
  asked: readonly Asked[]
): readonly Reply[] {
  if (answer?.status !== 200) {
    const status = answer === null ? 'no answer' : `HTTP ${answer.status}`;
    return asked.map(() => ({ ...NO_REPLY, status }));
  }
  const responses: unknown = fieldsOf(JSON.parse(answer.text))['responses'];
  const listed: readonly unknown[] = Array.isArray(responses) ? responses : [];
  return asked.map((_, index) => replyFrom(listed[index]));
}

const { heardAnotherWay } = onThePhone(APP);

const isHeardAnotherWay = (
  { question }: Asked,
  table: string,
  row: Row
): boolean =>
  heardAnotherWay.some(
    (way) => way.list === question && way.table === table && way.isIt(row)
  );

const idOf = (row: Row): string => String(row['id']);

export type ShownRow = {
  readonly table: string;
  readonly id: string;
  readonly row: Row;
};

export const rowsToShow = (asked: Asked, tables: Rows): readonly ShownRow[] =>
  Object.entries(tables).flatMap(([table, rows]) =>
    DECIDED_BY_THE_DEVICE.has(table)
      ? []
      : rows
          .filter((row) => !isHeardAnotherWay(asked, table, row))
          .map((row) => ({ table, id: idOf(row), row }))
  );

function asFarAsAnnounced(asked: Asked, shown: Rows, current: Rows): Rows {
  return Object.fromEntries(
    Object.entries(current).map(([table, rows]) => {
      const held = new Map((shown[table] ?? []).map((row) => [idOf(row), row]));
      const asHeard = (row: Row): readonly Row[] => {
        if (!isHeardAnotherWay(asked, table, row)) return [row];
        const known = held.get(idOf(row));
        return known === undefined ? [] : [known];
      };
      return [table, rows.flatMap(asHeard)];
    })
  );
}

export function isUpToDate(
  asked: Asked,
  shown: Reply | null,
  current: Reply
): boolean {
  if (shown?.status !== current.status) return false;
  if (shown.content === current.content) return true;
  const isList = Object.keys(current.tables).length > 0;
  return (
    isList &&
    inAnyOrder(shown.tables) ===
      inAnyOrder(asFarAsAnnounced(asked, shown.tables, current.tables))
  );
}
