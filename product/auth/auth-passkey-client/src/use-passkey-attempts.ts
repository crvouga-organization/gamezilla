import type { PasskeyClient } from '@platform/sign-in-shared/passkey-client';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { storedText } from '@product/moderation-shared/stored-text';
import { profileRowByIdSql } from '@product/profile-shared/profile-row-sql';
import { type Accessor, createSignal } from 'solid-js';
import type { PasskeyWays } from './passkey-method-row';

type Start = (runner: () => Promise<void>) => Promise<void>;

export type PasskeyAttempts = {
  readonly choices: PasskeyWays | null;
  readonly triedToReturn: Accessor<boolean>;
  readonly recovering: Start;
};

export function usePasskeyLabel(id: Accessor<string>): Accessor<string> {
  const { rows, isLoading } = createQuery(() => profileRowByIdSql(id()));
  return () => (isLoading() ? '' : (storedText(rows()[0]?.username) ?? ''));
}

export function usePasskeyAttempts(args: {
  readonly passkeys: PasskeyClient | undefined;
  readonly playerId: Accessor<string>;
  readonly start: Start;
}): PasskeyAttempts {
  const { passkeys } = args;
  const [triedToReturn, setTriedToReturn] = createSignal(false);
  const attempt = (back: boolean, runner: () => Promise<void>) => {
    setTriedToReturn(back);
    return args.start(runner);
  };
  const recovering: Start = (runner) => attempt(true, runner);
  if (passkeys === undefined)
    return { choices: null, triedToReturn, recovering };
  const label = usePasskeyLabel(args.playerId);
  return {
    choices: {
      create: () => {
        const name = label();
        void attempt(false, () =>
          passkeys.attempt({ purpose: 'create', name })
        );
      },
      signIn: () =>
        void attempt(true, () => passkeys.attempt({ purpose: 'sign-in' })),
    },
    triedToReturn,
    recovering,
  };
}
