import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { UiTestError } from './ui-test-error';

export class ElementNotFoundError extends UiTestError {
  readonly selectorDescription: string;

  constructor(selectorDescription: string, detail?: string) {
    assert.nonEmptyString(
      selectorDescription,
      'ElementNotFoundError: selectorDescription must be non-empty'
    );
    const suffix = detail ? ` — ${detail}` : '';
    super(`Element not found: ${selectorDescription}${suffix}`);
    this.name = 'ElementNotFoundError';
    this.selectorDescription = selectorDescription;
  }
}
