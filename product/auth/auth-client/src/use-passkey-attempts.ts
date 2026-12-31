import { createQuery } from '@platform/sync-engine-client/create-query';
import type { PasskeyWays } from '@product/auth-passkey-client/passkey-method-row';
import { storedText } from '@product/moderation-shared/stored-text';
import { profileRowByIdSql } from '@product/profile-shared/profile-row-sql';
import { type Accessor, createSignal } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';
import { useMyId } from './use-current-user';

type Start = (runner: () => Promise<void>) => Promise<void>;

export type PasskeyAttempts = {
  readonly choices: PasskeyWays | null;
  readonly triedToReturn: Accessor<boolean>;
  readonly recovering: Start;
};

export function usePasskeyLabel(): Accessor<string> {
  const id = useMyId();
  const { rows, isLoading } = createQuery(() => profileRowByIdSql(id()));
  return () => (isLoading() ? '' : (storedText(rows()[0]?.username) ?? ''));
}

export function usePasskeyAttempts(start: Start): PasskeyAttempts {
  const passkeys = useAuthClientPort().passkeys;
  const [triedToReturn, setTriedToReturn] = createSignal(false);
  const attempt = (back: boolean, runner: () => Promise<void>) => {
    setTriedToReturn(back);
    return start(runner);
  };
  const recovering: Start = (runner) => attempt(true, runner);
  if (passkeys === undefined)
    return { choices: null, triedToReturn, recovering };
  const label = usePasskeyLabel();
  return {
    choices: {
      create: () => {
        const name = label();
        void attempt(false, () => passkeys.createAccount(name));
      },
      signIn: () => void attempt(true, () => passkeys.signIn()),
    },
    triedToReturn,
    recovering,
  };
}
