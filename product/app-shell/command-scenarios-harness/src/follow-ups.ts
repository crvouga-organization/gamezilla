import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Setting } from '@product/product-server-harness/stage';

const CLAIMS_DELIVERIES = /^\s*UPDATE outbox_deliveries\s+SET claimed_until/;

export type FollowUps = {
  readonly withheld: RegExp | null;
  readonly needsARound: boolean;
  readonly isTried: (saves: number) => boolean;
};

export const FOLLOW_UPS: Readonly<Record<string, FollowUps>> = {
  'after each one': { withheld: null, needsARound: false, isTried: () => true },
  'after the last one': {
    withheld: CLAIMS_DELIVERIES,
    needsARound: true,
    isTried: (saves) => saves !== 1,
  },
};

const claimingNone = (inner: SqlClient, claims: RegExp): SqlClient => ({
  connect: () => inner.connect(),
  disconnect: () => inner.disconnect(),
  prepare: (query) => inner.prepare(query),
  run: (query) => inner.run(query),
  query: (query) =>
    claims.test(query.strings.join('?'))
      ? Promise.resolve([])
      : inner.query(query),
  transaction: (work, mode) => inner.transaction(work, mode),
});

const withoutFollowUps = (client: SqlClient, claims: RegExp): SqlClient => ({
  ...claimingNone(client, claims),
  transaction: (work, mode) =>
    client.transaction((tx) => work(claimingNone(tx, claims)), mode),
});

export function withFollowUps(
  setting: Setting,
  { withheld }: FollowUps
): Setting {
  if (withheld === null) return setting;
  const { point, parts } = setting;
  return {
    point,
    parts: {
      ...parts,
      connection: (client) =>
        withoutFollowUps(parts.connection(client), withheld),
    },
  };
}
