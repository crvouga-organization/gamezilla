import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class BrokenContract extends Error {
  readonly claim: string;
  constructor(claim: string, evidence: string) {
    assert.nonEmptyString(claim, 'a broken contract names what does not hold');
    super(evidence.length === 0 ? claim : `${claim}: ${evidence}`);
    this.name = 'BrokenContract';
    this.claim = claim;
  }
}
