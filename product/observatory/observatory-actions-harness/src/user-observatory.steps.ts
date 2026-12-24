import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { grantOperatorPermissions } from './operator-access-actions';
import { openPersonApp, openUserObservatory } from './user-observatory-actions';

Given(
  '{actor} is authorized to view the User Observatory',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(grantOperatorPermissions, actor, [
      PERMISSION.observatoryView,
    ]);
  }
);
Given('{actor} is using the app now', async (w, actor: Actor) => {
  await w.s.apply(openPersonApp, actor);
});
When('{actor} opens the User Observatory', async (w, actor: Actor) => {
  await w.s.apply(openUserObservatory, actor);
});
