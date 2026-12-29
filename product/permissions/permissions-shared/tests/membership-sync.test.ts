import { expect, test } from 'bun:test';
import { isMembershipTheme } from '@product/permissions-shared/membership-themes';
import { permissionRulesQuery } from '@product/permissions-shared/permission-rules-query';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PERMISSIONS_TOPIC_MAP } from '@product/permissions-shared/topic-map';

test('rule updates invalidate the right session without publishing settings or audit records', async () => {
  expect(PERMISSIONS_SUB.sessionQueries).toContain(permissionRulesQuery.name);
  expect(PERMISSIONS_SUB.queries).toContain(permissionRulesQuery);
  expect((await PERMISSIONS_SUB.mutations()).map((m) => m.name)).toContain(
    'publishMembershipRules'
  );
  const settings = PERMISSIONS_TOPIC_MAP.permissions_rules;
  const history = PERMISSIONS_TOPIC_MAP.permissions_rule_changes;
  const global = settings.topics({ owner_id: null });
  const personal = settings.topics({ owner_id: 'alice' });
  expect(global).toEqual(['system:client_config']);
  expect(personal).toEqual(['user:alice']);
  const { entryChannel } = permissionRulesQuery;
  if (!entryChannel)
    throw new Error('Membership changes must refresh the session');
  expect(entryChannel({}, { actorId: 'alice' })).toEqual([
    ...global,
    ...personal,
  ]);
  expect(settings.rowImage.publish()).toBe(false);
  expect(history.topics()).toEqual([]);
  expect(history.rowImage.publish()).toBe(false);
});

test('only published theme identifiers can be restored from a saved preference', () => {
  for (const name of ['default', 'twilight', 'aurora']) {
    expect(isMembershipTheme(name)).toBe(true);
  }
  for (const unknown of [null, 'Aurora', 'custom', {}, 0]) {
    expect(isMembershipTheme(unknown)).toBe(false);
  }
});
