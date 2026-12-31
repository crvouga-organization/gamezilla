import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import {
  ACCESS_RULES_ACTIVE,
  ClientConfigKey,
} from '@product/app-config-shared/client-config-keys';
import { ruleOwnerKey } from '@product/permissions-shared/access-rules';
import { decideGrantsForActor } from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { AccessIdentity } from '@product/permissions-shared/read-access';
import { readAccess } from '@product/permissions-shared/read-access';

const NOW_MS = Date.UTC(2026, 0, 1);
const TURNS = 50;
const NOBODY_SUBSCRIBES = {
  id: ruleOwnerKey(null),
  owner_id: null,
  revision: 1,
  settings: { [PERMISSION.billingSubscribe]: { value: false } },
};

const MEMBER: AccessIdentity = {
  actorId: 'ada',
  accountId: 'ada',
  isAnon: false,
};
const GUEST: AccessIdentity = {
  actorId: 'guest',
  accountId: null,
  isAnon: true,
};

const configured = (id: string, value: string) => ({
  id,
  value,
  deleted_at: null,
});

type Rows = Record<string, unknown>[];

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
};

function openRequest(stored: Readonly<Record<string, Rows>>) {
  const request = attachRequestReadScope({});
  const waiting = new Map<string, () => void>();
  const tableOf = (text: string): string =>
    Object.keys(stored).find((table) => text.includes(table)) ?? text;
  const openReader = () => {
    const asked: string[] = [];
    const query = (statement: Sql<unknown>): Promise<Rows> => {
      const table = tableOf(statement.sql);
      asked.push(table);
      const answer = Promise.withResolvers<Rows>();
      waiting.set(table, () => answer.resolve(stored[table] ?? []));
      return answer.promise;
    };
    return { asked, db: propagateRequestMeta(request, { query }) };
  };
  const answersArrive = async (tables: readonly string[]): Promise<void> => {
    for (const table of tables) {
      waiting.get(table)?.();
      await settled();
    }
  };
  return { openReader, answersArrive };
}

const ACCESS_TABLES = [
  'client_config',
  'billing_subscriptions',
  'permissions_rules',
];
const ORDERS = [
  ACCESS_TABLES,
  ['billing_subscriptions', 'client_config', 'permissions_rules'],
];

// regression: published-access-rules-turned-answers-into-refusals
for (const identity of [MEMBER, GUEST])
  for (const order of ORDERS)
    for (const isActive of [true, false])
      test(`whoever asks first reads all that decides about ${identity.actorId}, when the answers arrive as ${order.join(', ')} and rules are ${isActive ? 'published' : 'not published'}`, async () => {
        const { openReader, answersArrive } = openRequest({
          client_config: [
            configured(ClientConfigKey.billingEnabled, 'true'),
            ...(isActive ? [configured(ACCESS_RULES_ACTIVE, '1')] : []),
          ],
          billing_subscriptions: [],
          permissions_rules: [NOBODY_SUBSCRIBES],
        });
        const first = openReader();
        const second = openReader();
        const checked = readAccess(first.db, identity, NOW_MS);
        const decided = decideGrantsForActor(second.db, {
          identity,
          keys: [PERMISSION.matchmakingView, PERMISSION.billingSubscribe],
          nowMs: NOW_MS,
          clientAtMs: NOW_MS,
        });
        await answersArrive(order);

        await checked;
        expect(await decided).toEqual(
          identity === MEMBER && !isActive
            ? [PERMISSION.matchmakingView, PERMISSION.billingSubscribe]
            : [PERMISSION.matchmakingView]
        );
        expect(second.asked).toEqual([]);
        expect(first.asked).toEqual(
          ACCESS_TABLES.filter(
            (table) =>
              (table !== 'billing_subscriptions' || identity === MEMBER) &&
              (table !== 'permissions_rules' || isActive)
          )
        );
      });
