import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class HarnessProcessDied extends Error {
  constructor(clientId: string) {
    assert.nonEmptyString(
      clientId,
      'harness process died clientId must be non-empty'
    );
    super(`harness: client ${clientId} process died at a durable boundary`);
    this.name = 'HarnessProcessDied';
  }
}
