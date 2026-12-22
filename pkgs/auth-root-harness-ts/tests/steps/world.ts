import type { ProviderAnswers } from '@pkgs/auth-inhouse-harness-ts/types';
import type { ProviderStepArgs } from '@pkgs/auth-root-harness-ts/sign-in-people';
import type { SignInWorld } from '@pkgs/auth-root-harness-ts/sign-in-world';
import { SIGN_IN_TARGET, signInSetup } from '@pkgs/auth-root-harness-ts/system';
import type { OauthProviderId } from '@pkgs/auth-root-shared-ts/sign-in-method';
import { scenarioReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import { ScenarioError } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import type { WorldLifecycle } from '@pkgs/gherkin-shared-ts/registry';
import { setWorld, stepsFor } from '@pkgs/gherkin-shared-ts/registry';

const DEVICE_COUNT = 4;

const OUTSIDE_ACCOUNTS: Readonly<
  Record<OauthProviderId, Readonly<Record<string, string>>>
> = {
  google: {
    alice: 'alice@gmail.com',
    bob: 'bob@gmail.com',
    carol: 'uma@unverified.test',
    eve: 'chris@gmail.com',
  },
  apple: {
    alice: 'alice@icloud.com',
    carol: 'uma@unverified.test',
    dave: 'dan@icloud.com',
    eve: 'chris@gmail.com',
  },
};

export const SECOND_GOOGLE_ACCOUNT = 'wendy@workspace.test';

export type SignInSteps = {
  readonly s: SystemScript<SignInWorld>;
  readonly calls: string[];
  readonly devices: Map<string, string>;
  readonly accounts: Map<string, string>;
  readonly moved: Map<string, string>;
  readonly tried: Map<string, OauthProviderId>;
  readonly asked: string[];
  readonly links: Map<string, number>;
};

export const { Given, When, Then } = stepsFor<SignInSteps>();

export function emailOf(actor: string, provider: OauthProviderId): string {
  const email = OUTSIDE_ACCOUNTS[provider][actor];
  if (email === undefined) {
    throw new Error(`${actor} has no ${provider} account in these scenarios`);
  }
  return email;
}

export function device(w: SignInSteps, actor: string, nth = 1): string {
  const key = nth === 1 ? actor : `${actor}#${String(nth)}`;
  const known = w.devices.get(key);
  if (known !== undefined) return known;
  if (w.devices.size >= DEVICE_COUNT) {
    throw new Error(`no device left for ${key}`);
  }
  const id = `c${String(new Set(w.devices.values()).size)}`;
  w.devices.set(key, id);
  return id;
}

export function handOver(w: SignInSteps, from: string, to: string): string {
  const id = device(w, from);
  w.devices.set(to, id);
  return id;
}

export function currentEmailOf(
  w: SignInSteps,
  actor: string,
  provider: OauthProviderId
): string {
  return w.moved.get(`${actor}:${provider}`) ?? emailOf(actor, provider);
}

export function answers(
  w: SignInSteps,
  actor: string,
  provider: OauthProviderId,
  extra: Partial<ProviderAnswers> = {}
): ProviderAnswers {
  return {
    email: currentEmailOf(w, actor, provider),
    consent: 'allow',
    emailChoice: 'share',
    ...extra,
  };
}

export function onDevice(
  w: SignInSteps,
  actor: string,
  provider: OauthProviderId,
  options: {
    readonly extra?: Partial<ProviderAnswers>;
    readonly nth?: number;
  } = {}
): ProviderStepArgs {
  const { extra = {}, nth = 1 } = options;
  return {
    clientId: device(w, actor, nth),
    provider,
    answers: answers(w, actor, provider, extra),
  };
}

export function ownEmailAddress(actor: string): string {
  return `${actor}@example.com`;
}

export function linkOf(w: SignInSteps, actor: string): number {
  const link = w.links.get(actor);
  if (link === undefined) {
    throw new Error(`no earlier step had ${actor} ask for a sign-in link`);
  }
  return link;
}

export function accountOf(w: SignInSteps, actor: string): string {
  const account = w.accounts.get(actor);
  if (account === undefined) {
    throw new Error(`no earlier step signed ${actor} into an account`);
  }
  return account;
}

export function signInLifecycle(
  target: typeof SIGN_IN_TARGET
): WorldLifecycle<SignInSteps> {
  return {
    create: async (ctx) => ({
      s: await target.open(signInSetup(ctx.testId, DEVICE_COUNT)),
      calls: [],
      devices: new Map(),
      accounts: new Map(),
      moved: new Map(),
      tried: new Map(),
      asked: [],
      links: new Map(),
    }),
    calls: (w) => w.calls,
    failed: async (w, cause) => {
      if (cause instanceof ScenarioError) return;
      const { scenario, failure } = await w.s.finish();
      w.calls.push(
        JSON.stringify(scenarioReplay(scenario, failure?.fingerprint ?? null))
      );
      if (failure !== null) w.calls.push(failure.message);
    },
    dispose: async (w) => {
      await w.s[Symbol.asyncDispose]();
    },
  };
}

export function useSignInWorld(): void {
  setWorld(signInLifecycle(SIGN_IN_TARGET));
}
