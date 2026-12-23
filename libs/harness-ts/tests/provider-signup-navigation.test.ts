import { expect, test } from 'bun:test';
import { completeProviderSignIn } from '@libs/harness-ts/provider-walk';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { unwired, unwiredDriver, unwiredDriverNode } from './unwired-driver';

const google = 'http://google.test';
const app = 'http://app.test';

function readyDocumentFor(phase: string) {
  if (phase === 'app') return { origin: app, title: 'Account' };
  return {
    origin: google,
    title:
      phase === 'chooser'
        ? 'Choose an account · OAuth · emulates'
        : 'Create account · OAuth · emulates',
  };
}

type Phase = 'chooser' | 'signup' | 'submitted' | 'consent' | 'app';
type Walk = { phase: Phase };

function providerControls(
  walk: Walk,
  rejection: string | undefined,
  record: { readonly taps: string[]; readonly inputs: string[] }
) {
  return {
    get: (id: string) =>
      unwiredDriverNode({
        attribute: () => Promise.resolve(null),
        isVisible: () =>
          new Promise((resolve) => {
            resolve(id === 'oauth-mock-' + walk.phase);
          }),
        input: (value: string) =>
          new Promise<void>((resolve) => {
            record.inputs.push(value);

            resolve();
          }),
        text: () =>
          new Promise((resolve) => {
            expect(id).toBe('oauth-mock-signup-error');
            resolve(rejection ?? null);
          }),
        tap: () => {
          record.taps.push(id);
          if (id === 'oauth-mock-create-account') walk.phase = 'signup';
          if (id === 'oauth-mock-signup-submit') walk.phase = 'submitted';
          if (id === 'oauth-mock-allow') walk.phase = 'app';
          return Promise.resolve();
        },
      }),
    visibleRegion: () =>
      Promise.resolve(
        walk.phase === 'consent' ? 'oauth-mock-consent' : 'oauth-mock-signup'
      ),
    exposedControl: () => Promise.resolve(false),
  };
}

function providerSession(walk: Walk, rejection: string | undefined) {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  return {
    ports: {
      timers,
      ui: { kind: 'bun-webview' as const, webOrigin: app },
      http: {
        kind: 'stack' as const,
        origin: 'http://api.test',
        billingOrigin: 'http://billing.test',
        idpOrigins: { google, apple: 'http://apple.test' },
        accountTag: 'test',
      },
    },
    scheduler: { virtual: true, clock, starvedAdvances: () => 0 },
    advanceTime: () => {
      if (walk.phase === 'submitted' && !rejection) walk.phase = 'consent';
      return Promise.resolve();
    },
    waitForIdle: () => Promise.resolve(),
  };
}

function signup(rejection?: string) {
  const walk: Walk = { phase: 'chooser' };
  const record: Record<'taps' | 'inputs', string[]> = { taps: [], inputs: [] };
  const ui = providerControls(walk, rejection, record);
  const browser = {
    currentUrl: unwired,
    waitForNavigation: unwired,
    documentControls: () => ui,
    readyDocument: () => Promise.resolve(readyDocumentFor(walk.phase)),
  };
  const result = completeProviderSignIn({
    s: {
      actors: new Map([['alice', { browser, ui: unwiredDriver() }]]),
      session: providerSession(walk, rejection),
    },
    ui,
    actorId: 'alice',
    answers: { provider: 'google', email: 'alice@example.com' },
    done: () =>
      new Promise((resolve) => {
        resolve(walk.phase === 'app');
      }),
  });
  return { result, taps: record.taps, inputs: record.inputs };
}

test('an unlisted Google account signs up once and consents while the native title still reads signup', async () => {
  const { result, taps, inputs } = signup();
  await result;
  expect(inputs).toEqual(['alice', 'alice@example.com']);
  expect(taps).toEqual([
    'oauth-mock-create-account',
    'oauth-mock-signup-submit',
    'oauth-mock-allow',
  ]);
});

test.each([
  [
    'This email already has an account. Go back to choose it.',
    'this email already has an account',
  ],
  [
    'Enter a full name and a valid email address.',
    'the submitted signup details',
  ],
])(
  'a rejected signup reports its provider verdict without submitting again',
  async (alert, reason) => {
    const { result, taps } = signup(alert);
    await expect(result).rejects.toThrow(reason);
    expect(taps).toEqual([
      'oauth-mock-create-account',
      'oauth-mock-signup-submit',
    ]);
  }
);
