import { assert } from '@platform/assert-shared/singleton';

export class NotThereYet extends Error {
  constructor(message: string) {
    assert.nonEmptyString(message, 'NotThereYet must say what is missing');
    super(message);
    this.name = 'NotThereYet';
  }
}
