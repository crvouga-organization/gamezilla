import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { UiTestError } from './ui-test-error';

export class NotImplementedError extends UiTestError {
  readonly operation: string;
  readonly driverKind: string;

  constructor(driverKind: string, operation: string, detail?: string) {
    assert.nonEmptyString(
      driverKind,
      'NotImplementedError: driverKind must be non-empty'
    );
    assert.nonEmptyString(
      operation,
      'NotImplementedError: operation must be non-empty'
    );
    const suffix = detail ? `: ${detail}` : '';
    super(`Driver "${driverKind}" does not implement "${operation}"${suffix}`);
    this.name = 'NotImplementedError';
    this.driverKind = driverKind;
    this.operation = operation;
  }
}
