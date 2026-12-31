import { describe, expect, test } from 'bun:test';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';

describe('governance renames', () => {
  test('an unrelated watched path cannot replace a required file', () => {
    for (const path of ['mise-tasks/ci-contracts', 'biome.json']) {
      const destination = '.github/workflows/other.yml';
      const errors = governanceInvariantViolations(
        { [path]: null, [destination]: '{}' },
        new Map([[path, destination]])
      );
      expect(errors.join()).toContain(
        path + ' moved away from its governance path'
      );
    }
  });

  test('a move cannot bypass digest review at the destination', () => {
    const destination = 'biome.json';
    expect(
      governanceInvariantViolations(
        { [destination]: '{}' },
        new Map([['old/biome.json', destination]])
      ).join()
    ).toContain(destination + ' requires a separately reviewed policy digest');
  });
});
