import { msg } from '@lingui/core/macro';

const TRANSIENT_CONNECTION_ERROR = 'The connection is currently unavailable.';

export function isTransientConnectionError(error: string | null): boolean {
  return error === TRANSIENT_CONNECTION_ERROR;
}

export function puzzleStartNotice(
  refusal: { readonly code: string } | undefined,
  connection: { readonly online: boolean }
) {
  if (connection.online || refusal?.code !== 'PUZZLE_UNAVAILABLE') return null;
  return msg`Reconnect to get this puzzle. Your saved attempts are kept.`;
}
