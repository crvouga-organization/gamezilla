declare module 'pg/lib/utils' {
  export function prepareValue(value: unknown): string | Buffer | null;
}

declare module 'pg/lib/type-overrides' {
  export default class TypeOverrides {
    getTypeParser(oid: number, format: 'text'): (value: string) => unknown;
  }
}
