import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import { AuthLinkRequiredError } from '@platform/sign-in-client/auth-link-required-error';
import { AUTH_SSO_CANCELLED_ERROR } from '@platform/sign-in-inhouse-client/auth-client-http';
import { createInhouseAuthClient } from '@platform/sign-in-inhouse-client/create-inhouse-auth-client';
import {
  createAuthCookieJar,
  createInProcessOpenAuthSession,
} from '@platform/sign-in-inhouse-client/in-process-open-auth-session';
import type { AuthClientStorage } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import {
  createBearerTokenStore,
  createInMemoryAuthClientStorage,
} from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

import {
  AUTH_SYSTEM_BASE_URL,
  AUTH_SYSTEM_CALLBACK_URL,
} from './relying-party';
import type { ActorOutcome, ActorState, AuthStore } from './types';

const OFFLINE_ERROR = 'Failed to fetch (offline)';

export function startActor(args: {
  readonly id: string;
  readonly store: AuthStore;
  readonly session: Session;
  readonly storage?: AuthClientStorage;
}): ActorState {
  const bearerStore = createBearerTokenStore({
    storage: args.storage ?? createInMemoryAuthClientStorage(),
    storageKey: 'myapp.auth.bearer',
  });
  const jar = createAuthCookieJar();
  const state: Pick<ActorState, 'online' | 'answers'> = {
    online: true,
    answers: { email: '', consent: 'allow', emailChoice: 'share' },
  };
  const fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    if (!state.online) throw new TypeError(OFFLINE_ERROR);
    const url = input instanceof Request ? input.url : String(input);
    return await args.store.wire(url, init);
  };
  const port = createInhouseAuthClient({
    baseURL: AUTH_SYSTEM_BASE_URL,
    clock: args.session.ports.clock,
    timers: args.session.ports.timers,
    fetch,
    bearerStore,
    callbackUrl: AUTH_SYSTEM_CALLBACK_URL,
    openAuthSession: (url, callbackUrl) =>
      createInProcessOpenAuthSession({
        fetch,
        jar,
        account: { email: state.answers.email },
        consent: state.answers.consent,
        answers: { email_choice: state.answers.emailChoice },
      })(url, callbackUrl),
  });
  return Object.assign(state, {
    id: args.id,
    port,
    bearerStore,
    pendingLink: null,
    last: null,
    offered: null,
    ticket: null,
    bearer: null,
  });
}

function classify(error: unknown): ActorOutcome {
  if (error instanceof AuthLinkRequiredError) {
    return { kind: 'link_required', token: error.token };
  }
  if (error instanceof AuthFlowError)
    return { kind: 'error', code: error.code };
  const message = error instanceof Error ? error.message : String(error);
  if (message === AUTH_SSO_CANCELLED_ERROR) {
    return { kind: 'error', code: AUTH_ERROR.cancelled };
  }
  return { kind: 'failed', message };
}

export async function runClient(
  actor: ActorState,
  call: () => Promise<unknown>
): Promise<ActorOutcome> {
  let outcome: ActorOutcome;
  try {
    await call();
    outcome = { kind: 'ok' };
  } catch (error) {
    outcome = classify(error);
  }
  actor.last = outcome;
  actor.bearer = await actor.bearerStore.read();
  return outcome;
}
