/// <reference types="./pg-utils" />
import TypeOverrides from 'pg/lib/type-overrides';
import { prepareValue } from 'pg/lib/utils';

const PARSED_BY_DRIVER: Readonly<Record<string, number>> = {
  json: 114,
  date: 1082,
  timestamp: 1114,
  timestamptz: 1184,
  interval: 1186,
  jsonb: 3802,
  'json[]': 199,
  'bool[]': 1000,
  'bytea[]': 1001,
  'int2[]': 1005,
  'int4[]': 1007,
  'text[]': 1009,
  'bpchar[]': 1014,
  'varchar[]': 1015,
  'int8[]': 1016,
  'float4[]': 1021,
  'float8[]': 1022,
  'timestamp[]': 1115,
  'date[]': 1182,
  'time[]': 1183,
  'timestamptz[]': 1185,
  'interval[]': 1187,
  'numeric[]': 1231,
  'uuid[]': 2951,
  'jsonb[]': 3807,
};

const DRIVER_PARSERS = new TypeOverrides();

type Row = Record<string, unknown>;

type Answer = {
  readonly columns: readonly string[];
  readonly columnTypes: readonly string[];
  readonly rows: readonly Row[];
};

type Column = {
  readonly name: string;
  readonly convert: (value: unknown) => unknown;
};

const toBuffer = (value: unknown): unknown =>
  value instanceof Uint8Array ? Buffer.from(value) : value;

function converterFor(type: string): Column['convert'] | null {
  if (type === 'bytea') return toBuffer;
  const oid = PARSED_BY_DRIVER[type];
  if (oid === undefined) return null;
  const parse = DRIVER_PARSERS.getTypeParser(oid, 'text');
  return (value) => (typeof value === 'string' ? parse(value) : value);
}

function convertedColumns({ columns, columnTypes }: Answer): readonly Column[] {
  return columns.flatMap((name, index) => {
    const convert = converterFor(columnTypes[index] ?? '');
    return convert === null ? [] : [{ name, convert }];
  });
}

export function withDriverValues<T extends Row>(answer: Answer): readonly T[];
export function withDriverValues(answer: Answer): readonly Row[] {
  const converted = convertedColumns(answer);
  if (converted.length === 0) return answer.rows;
  return answer.rows.map((row) => {
    const values: Row = { ...row };
    for (const { name, convert } of converted)
      values[name] = convert(row[name]);
    return values;
  });
}

export const toDriverParameters = (
  values: readonly unknown[]
): (string | Buffer | null)[] => values.map((value) => prepareValue(value));
