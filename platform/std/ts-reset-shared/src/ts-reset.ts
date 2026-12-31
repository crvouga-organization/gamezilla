import '@total-typescript/ts-reset';

declare global {
  interface JSON {
    parse(text: string): unknown;
  }
}
