// @io-wall-ok filesystem

import type { Layer, Obligation } from '@pkgs/conformance-shared-ts/evidence';

export type RecordObligation = (obligation: Obligation) => void;

const DETAIL_CHARS = 2000;

export function failureDetail(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause);
  return text.length <= DETAIL_CHARS ? text : `${text.slice(0, DETAIL_CHARS)}…`;
}

export async function decide(input: {
  readonly record: RecordObligation;
  readonly id: string;
  readonly layer: Layer;
  readonly body: () => Promise<string | undefined> | string | undefined;
}): Promise<void> {
  const { record, id, layer } = input;
  let detail: string | undefined;
  try {
    detail = await input.body();
  } catch (cause) {
    record({ id, layer, status: 'fail', detail: failureDetail(cause) });
    throw cause;
  }
  record(
    detail === undefined
      ? { id, layer, status: 'pass' }
      : { id, layer, status: 'pass', detail }
  );
}
