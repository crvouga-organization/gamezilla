import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import {
  observatoryDenied,
  openUserObservatory,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';

const SHOWN_MS = 10_000;

Given(
  '{actor} is not authorized to view the User Observatory',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
  }
);
Given('{actor} has opened the User Observatory', async (w, actor: Actor) => {
  await w.s.apply(signInWithGoogle, actor);
  await w.s.apply(grantOperatorPermissions, actor, [
    PERMISSION.observatoryView,
  ]);
  await w.s.apply(openUserObservatory, actor);
});
Given(
  '{actor} is authorized to watch someone live',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(grantOperatorPermissions, actor, [
      PERMISSION.observatoryView,
      PERMISSION.observatoryWatch,
    ]);
  }
);
Given(
  '{actor} is not authorized to watch someone live',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithGoogle, actor);
    await w.s.apply(grantOperatorPermissions, actor, [
      PERMISSION.observatoryView,
    ]);
  }
);
Then('{actor} is told that permission is required', async (w, actor: Actor) => {
  await w.s.until((s) => observatoryDenied(s, actor), {
    pred: Boolean,
    maxMs: SHOWN_MS,
  });
});
