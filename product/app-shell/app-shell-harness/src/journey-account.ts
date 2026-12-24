import { expect } from 'bun:test';
import { dismissDialogOutcome } from '@platform/ui-testing-shared/dismiss-dialog-outcome';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import { ageUsername } from '@product/profile-harness/age-username';
import {
  openProfileEdit,
  setUsername,
} from '@product/profile-harness/profile-actions';
import { readProfileUsernameShown } from '@product/profile-harness/profile-ui-reads';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  dismissSignedIn,
  openSignInModal,
  signedInToastShown,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { chooseGlobalMenuItem } from '@product/test-world-harness/driver-gestures';
import {
  actorEmail,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import { completeProviderSignIn } from '@product/test-world-harness/provider-walk';
import { type Device, device } from './journey-app';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

export const original = 'alicia';
async function originalProfile(w: AppWorld) {
  await w.s.apply(signInWithGoogle, original);
  await w.s.apply(ageUsername, original);
  await w.s.apply(openProfileEdit, original);
  await w.s.apply(setUsername, original, 'alicia_harbor');
  await w.s.advanceTime(1000);
  const other = await device(w, original);
  const name = await other.ui.get(H.profileDisplayUsername).text();
  const account = await signedInAccountOf(other.s, original);
  if (!account || !name)
    throw new Error('First device lacks an account or name');
  return { account, name };
}

export async function existing(w: AppWorld) {
  const { account, name } = await originalProfile(w);
  const d = await device(w);
  await d.guest();
  const signed = async () => {
    expect(await signedInAccountOf(d.s, d.id)).toBe(account);
  };
  const profile = async () => {
    await w.s.until((s) => readProfileUsernameShown(s, d.id), {
      pred: (shown) => '@' + shown === name,
      maxMs: 15000,
    });
  };
  const steps: Transition[] = [
    via('Starts signing in', 'App: Signing in', async () => {
      await openSignInModal(d.ui);
      await d.see(H.authMethodGoogle);
    }),
    via('Chooses Google online', 'Sign In: At Google or Apple', async () => {
      await d.hit(H.authMethodGoogle);
      await d.see('oauth-mock-chooser');
    }),
    via(
      'Provider proves an existing account',
      'Sign In: Sign-in completed',
      async () => {
        await completeProviderSignIn({
          s: d.s,
          ui: d.ui,
          actorId: d.id,
          answers: { provider: 'google', email: actorEmail(d.s, original) },
          done: () => signedInToastShown(d.ui),
        });
        await d.see(H.authSignedInDone);
      }
    ),
    via(
      'SignedIn',
      ['Identity: Account signed in', 'Sign In: Sign-in completed'],
      async () => {
        await signed();
        await dismissSignedIn(d.ui);
        await d.hidden(H.authSignedInDone);
      }
    ),
    via(
      'Returns to their profile after signing in',
      'App: Profile',
      async () => {
        await d.tab(H.tabProfile);
        await profile();
      }
    ),
  ];
  return { d, signed, profile, account, steps };
}
export async function returnToProfile(w: AppWorld): Promise<Path> {
  const { steps, signed, profile } = await existing(w);
  return {
    steps,
    ends: {
      'Identity: Account signed in': signed,
      'Profile: Viewing the profile': profile,
    },
  };
}

async function guestProfile(d: Device) {
  await d.tab(H.tabProfile);
  await d.see(H.profileEdit);
  await d.guest();
}
export async function leaveAccount(w: AppWorld): Promise<Path> {
  const { steps, d, account } = await existing(w);
  return {
    steps: [
      ...steps,
      via('Chooses to sign out', 'Profile: Confirming sign out', async () => {
        await chooseGlobalMenuItem(d.ui, H.globalMenuAccount, JOURNEY_WAIT_MS);
        await d.hit(H.accountSignOut);
        await d.see(H.authSignOutConfirm);
      }),
      via('Confirms signing out', 'Profile: Signing out', async () => {
        await d.hit(H.authSignOutConfirm);
        await d.see(H.accountSignIn);
      }),
      via(
        'SignedOut',
        ['Identity: Guest', 'Profile: Viewing the profile'],
        async () => {
          await dismissDialogOutcome(
            d.ui,
            H.authSignOutModal,
            H.authSignOutDone,
            { timeoutMs: JOURNEY_WAIT_MS }
          );
          await d.hit(H.navBack);
          await d.guest();
        }
      ),
    ],
    ends: {
      'Identity: Guest': async () => {
        await d.guest();
        expect(await signedInAccountOf(d.s, original)).toBe(account);
      },
      'Profile: Viewing the profile': () => guestProfile(d),
    },
  };
}
