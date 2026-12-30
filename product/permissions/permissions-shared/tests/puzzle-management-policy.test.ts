import { expect, test } from 'bun:test';
import { decide } from '@platform/policy-shared/decision';
import { resolveSubject } from '@platform/policy-shared/resolve';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { permissionPolicyForAdmins } from '@product/permissions-shared/permission-policy';

function mayManage(accountId: string | null, allowlist: readonly string[]) {
  const policy = permissionPolicyForAdmins(allowlist);
  const subject = resolveSubject(policy, {
    auth: accountId === null ? 'anonymous' : 'verified',
    accountId,
    entitlement: 'none',
    subscription: 'none',
    billing: 'off',
  });
  return decide(policy, subject, PERMISSION.puzzlesManage).allowed;
}

test('each environment grants puzzle management only to its configured accounts', () => {
  expect(mayManage('dev-manager', ['dev-manager'])).toBe(true);
  expect(mayManage('production-manager', ['dev-manager'])).toBe(false);
  expect(mayManage(null, ['dev-manager'])).toBe(false);
  expect(mayManage('dev-manager', [])).toBe(false);
});
