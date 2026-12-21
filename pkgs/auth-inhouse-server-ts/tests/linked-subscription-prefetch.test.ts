import { expect, test } from 'bun:test';
import { createAuthServerAdapter } from '@pkgs/auth-inhouse-server-ts/create-auth-server-adapter';
import {
  skipLinkedSubscriptionPrefetch,
  takeLinkedSubscriptionRead,
} from '@pkgs/auth-root-shared-ts/linked-subscription-prefetch';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

test('verifying a session on the save transaction also starts the subscription read', async () => {
  const queries: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const db = {
    query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
      queries.push(query.sql);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise<T[]>((resolve) => {
        setImmediate(() => {
          inFlight -= 1;
          resolve([]);
        });
      });
    },
  };
  const { clock } = createHarnessClock();
  const verified = await createAuthServerAdapter({
    getSql: () => {
      throw new Error('session read used the outer client');
    },
    clock,
    createId: () => 'id-1',
    secret: 'prefetch-secret',
    linkAppAccount: true,
  }).verifySessionToken('token', db);
  expect(verified).toBeNull();
  expect(maxInFlight).toBe(2);
  expect(queries.some((statement) => statement.includes('idp_sessions'))).toBe(
    true
  );
  expect(
    queries.some((statement) => statement.includes('billing_subscriptions'))
  ).toBe(true);
  const subscriptions = takeLinkedSubscriptionRead(db);
  expect(subscriptions).toBeDefined();
  expect(await subscriptions).toEqual([]);
  expect(takeLinkedSubscriptionRead(db)).toBeUndefined();
});

test('skipLinkedSubscriptionPrefetch suppresses the linked subscription query on verifySessionToken', async () => {
  const queries: string[] = [];
  const db = {
    query<T extends Record<string, unknown>>(query: Sql<T>): Promise<T[]> {
      queries.push(query.sql);
      return Promise.resolve([]);
    },
  };
  skipLinkedSubscriptionPrefetch(db);
  const { clock } = createHarnessClock();
  const verified = await createAuthServerAdapter({
    getSql: () => {
      throw new Error('session read used the outer client');
    },
    clock,
    createId: () => 'id-1',
    secret: 'prefetch-secret',
    linkAppAccount: true,
  }).verifySessionToken('token', db);
  expect(verified).toBeNull();
  expect(queries.some((statement) => statement.includes('idp_sessions'))).toBe(
    true
  );
  expect(
    queries.some((statement) => statement.includes('billing_subscriptions'))
  ).toBe(false);
  expect(takeLinkedSubscriptionRead(db)).toBeUndefined();
});
