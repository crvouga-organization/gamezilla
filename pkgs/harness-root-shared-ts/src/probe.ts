import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class ActionNotEnabled extends Error {
  readonly action: string;
  constructor(action: string) {
    assert.nonEmptyString(action, 'ActionNotEnabled action must be non-empty');
    super(`ActionNotEnabled: '${action}'`);
    this.name = 'ActionNotEnabled';
    this.action = action;
  }
}
