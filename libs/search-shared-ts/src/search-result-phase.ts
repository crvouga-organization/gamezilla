export type SearchResultPhase =
  | 'needs-connection'
  | 'failed'
  | 'searching'
  | 'empty'
  | 'results';

export function searchResultPhase(input: {
  readonly searching: boolean;
  readonly needsConnection: boolean;
  readonly failed?: boolean;
  readonly resultCount: number;
}): SearchResultPhase {
  if (input.searching) return 'searching';
  if (input.resultCount > 0) return 'results';
  if (input.needsConnection) return 'needs-connection';
  if (input.failed === true) return 'failed';
  return 'empty';
}

export function peopleSearchShowsAnswer(input: {
  readonly loading: boolean;
  readonly empty: boolean;
  readonly needsConnection: boolean;
  readonly failed?: boolean;
  readonly denied: boolean;
  readonly paintedRow: boolean;
}): boolean {
  if (input.loading) return false;
  return (
    input.empty ||
    input.needsConnection ||
    input.failed === true ||
    input.denied ||
    input.paintedRow
  );
}
