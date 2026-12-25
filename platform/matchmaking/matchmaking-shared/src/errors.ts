import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class MatchmakingSchemaDriftError extends Error {
  readonly __matchmaking_schema_drift_error = true as const;

  constructor(
    public readonly expected: string,
    public readonly actual: string
  ) {
    assert.nonEmptyString(
      expected,
      'expected schema fingerprint must be non-empty'
    );
    assert.nonEmptyString(
      actual,
      'actual schema fingerprint must be non-empty'
    );
    super(
      `Matchmaking: schema drift detected. ` +
        `Configured fingerprint: ${expected}. ` +
        `Database fingerprint: ${actual}. ` +
        `Re-run migrate() with the correct schema, or restart this ` +
        `process with the deployed schema. Refusing to serve to avoid ` +
        `silently producing zero matches.`
    );
    this.name = 'MatchmakingSchemaDriftError';
  }
}
