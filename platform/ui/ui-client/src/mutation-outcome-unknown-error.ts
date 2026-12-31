import type { ComponentDataSet } from '@platform/ui-shared/component-id';

export class MutationOutcomeUnknownError extends Error {
  override readonly name = 'MutationOutcomeUnknownError';
  constructor() {
    super(
      'This choice has not been confirmed yet. You can close this and keep using the app.'
    );
  }
}

const EXPLAINED = 'ExplainedError';

export function explainedError(reason: string): Error {
  return Object.assign(new Error(reason), { name: EXPLAINED });
}

export function explanationOf(error: Error | null): string | undefined {
  return error?.name === EXPLAINED ? error.message : undefined;
}

export function failureMark(error: Error | null): ComponentDataSet {
  return explanationOf(error) === undefined ? { unexplained: 'true' } : {};
}
