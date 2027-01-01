import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
  signOut,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { shownText } from '@product/test-world-harness/observations';
import { openAccount } from '@product/test-world-harness/shell-actions';
import { openAccountScreen } from '@product/test-world-harness/sign-in-method-actions';

export const proveAccount = scenarioAction({
  name: 'proveAccount',
  act: async (s, actor: string, person: string = actor) => {
    await ensureActor(s, actor);
    if ((await signedInAccountOf(s, actor)) !== null) {
      await Promise.resolve(openAccount.act(s, actor));
      await Promise.resolve(signOut.act(s, actor));
    }
    if (person === actor) await Promise.resolve(signInWithGoogle.act(s, actor));
    else await Promise.resolve(signInWithGoogleAsAccount.act(s, actor, person));
  },
});

export const openPrivacy = scenarioAction({
  name: 'openPrivacy',
  act: async (s, actor: string, task: 'export' | 'delete' | 'receipt') => {
    await ensureActor(s, actor);
    const handle = s.actors.get(actor);
    if (handle === undefined) throw new Error('Privacy actor missing');
    const target = handle.ui.get(
      {
        export: 'privacy-export-task',
        delete: 'privacy-deletion-task',
        receipt: 'privacy-deletion-receipt',
      }[task]
    );
    if (task === 'receipt' || (await signedInAccountOf(s, actor)) === null) {
      // A receipt must be reachable again, even after sign-out and a reload.
      await handle.openLink('/profile/privacy');
      await handle.ui.get(`privacy-open-${task}`).tap();
    } else if (
      !(await target.isVisible()) ||
      (await handle.ui.get('privacy-export-owner-denial').isVisible())
    ) {
      await openAccountScreen(s, handle.ui);
      await handle.ui
        .get(task === 'delete' ? 'account-delete' : 'account-privacy')
        .tap();
    }
    await target.expect.visible();
  },
});

export const reviewDeletion = scenarioAction({
  name: 'reviewDeletion',
  act: async (s, actor: string) => {
    await Promise.resolve(openPrivacy.act(s, actor, 'delete'));
    await choosePrivacyControl(
      s,
      actor,
      'privacy-delete-review',
      'privacy-delete-access'
    );
  },
});

export const confirmDeletion = scenarioAction({
  name: 'confirmDeletion',
  act: async (s, actor: string) => {
    await ensureActor(s, actor);
    const ui = await actorUi(s, actor);
    if (!(await ui.get('privacy-delete-confirm').isVisible()))
      await Promise.resolve(reviewDeletion.act(s, actor));
    const shown = await pollUntil(
      s,
      async () => {
        if (await ui.get('privacy-delete-confirm').isVisible())
          return 'confirmation';
        if (await ui.get('privacy-delete-access').isVisible()) return 'refused';
        return null;
      },
      { maxMs: 5_000, description: 'deletion confirmation or its refusal' }
    );
    if (shown !== 'confirmation') return;
    await ui.get('privacy-delete-confirm').tap();
    await pollUntil(
      s,
      async () => {
        if (await ui.get('privacy-deletion-outcome').isVisible()) return true;
        if (
          !(await ui.get('privacy-delete-modal').isVisible()) &&
          (await ui.get('privacy-delete-denial').isVisible())
        )
          return true;
        const modal = await shownText(s, actor, ['privacy-delete-modal']);
        return modal?.includes('failed') || modal?.includes('Try again')
          ? true
          : null;
      },
      { maxMs: 20_000, description: 'account deletion outcome' }
    );
  },
});

export const cancelDeletion = scenarioAction({
  name: 'cancelDeletion',
  act: async (s, actor: string) => {
    await (await actorUi(s, actor)).key('escape');
  },
});

export const askForExport = scenarioAction({
  name: 'askForExport',
  act: async (s, actor: string) => {
    await Promise.resolve(openPrivacy.act(s, actor, 'export'));
    await choosePrivacyControl(
      s,
      actor,
      'privacy-export-request',
      'privacy-export-access'
    );
    await s.session.waitForIdle();
  },
});

async function choosePrivacyControl(
  s: ProductHarness,
  actor: string,
  control: string,
  denial: string
): Promise<void> {
  const ui = await actorUi(s, actor);
  const available = await pollUntil(
    s,
    async () => {
      if (await ui.get(control).isVisible()) return 'allowed';
      if (await ui.get(denial).isVisible()) return 'denied';
      return null;
    },
    { maxMs: 5_000, description: `${control} or its permission explanation` }
  );
  if (available === 'allowed') await ui.get(control).tap();
}

export const confirmExportReplacement = scenarioAction({
  name: 'confirmExportReplacement',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await ui.get('privacy-export-replace-confirm').tap();
    await s.session.waitForIdle();
  },
});

export const requestExport = scenarioAction({
  name: 'requestExport',
  act: async (s, actor: string) => {
    await Promise.resolve(askForExport.act(s, actor));
    const ui = await actorUi(s, actor);
    if (await ui.get('privacy-export-replace-confirm').isVisible())
      await Promise.resolve(confirmExportReplacement.act(s, actor));
  },
});
