import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { openGlobalMenu } from '@product/test-world-harness/driver-gestures';
import {
  atTabShell,
  expectVisible,
  JOURNEY_WAIT_MS,
  tap,
} from './journey-gestures';
import type { JourneyBrowser } from './journey-types';

export async function appBooted(ui: Driver): Promise<void> {
  await atTabShell(ui);
  await ui
    .get(Handles.bootLoading)
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  await expectVisible(ui, Handles.tabSpaces);
  await expectVisible(ui, Handles.tabProfile);
}

export async function openSignInOptions(ui: Driver): Promise<void> {
  await atTabShell(ui);
  await openGlobalMenu(ui, Handles.globalMenuAccount, JOURNEY_WAIT_MS);
  await tap(ui, Handles.globalMenuAccount);
  await tap(ui, Handles.accountSignIn);
}
export async function startGoogleSignIn(ui: Driver): Promise<void> {
  await openSignInOptions(ui);
  await tap(ui, Handles.authMethodGoogle);
}

function googleAuthorizationUrl(
  url: string,
  expectedOrigin: string
): URL | null {
  try {
    let parsed = new URL(url);
    for (let hop = 0; hop < 4; hop += 1) {
      if (parsed.origin !== expectedOrigin) return null;
      if (parsed.searchParams.has('redirect_uri')) return parsed;
      const next = parsed.searchParams.get('continue');
      if (next === null) return null;
      parsed = new URL(next);
    }
    return null;
  } catch {
    return null;
  }
}

export async function expectGoogleHandOff(
  browser: JourneyBrowser
): Promise<void> {
  const parse = (url: string) =>
    googleAuthorizationUrl(url, browser.googleAuthorizationOrigin);
  const authorize = parse(
    await browser.waitForNavigation(
      (url) => parse(url) !== null,
      JOURNEY_WAIT_MS
    )
  );
  if (authorize === null)
    throw new Error('Google authorization URL is missing');
  validation.ok(
    authorize.searchParams.get('response_type') === 'code',
    'Google was not asked for an authorization code'
  );
  validation.ok(
    (authorize.searchParams.get('state') ?? '').length > 0,
    'Google was not given the state needed to return to the app'
  );
  const expected = `${browser.oauthCallbackOrigin}/api/auth/callback/google`;
  const redirectUri = authorize.searchParams.get('redirect_uri');
  validation.ok(
    redirectUri === expected,
    `Google redirect_uri is ${String(redirectUri)}, expected ${expected}`
  );
}
