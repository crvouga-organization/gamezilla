import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import { setBrowserLocalIdentity } from '@product/app-env-client/browser-identity';
import { useBugReportAccount } from '@product/auth-client/bug-report-account';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, createMemo, useContext } from 'solid-js';

export type LocalIdentityValue = {
  readonly userId: Accessor<string | null>;
  readonly deviceId: Accessor<string | null>;
  readonly sessionToken: Accessor<string | null>;
};

const LocalIdentityContext = createContext<LocalIdentityValue>();

function nonEmpty(value: string | null): string | null {
  return value !== null && value.length > 0 ? value : null;
}

export function LocalIdentityProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const userItem = createSecureStorageItem(LAST_LOCAL_ACCOUNT_ID_KEY);
  const deviceItem = createSecureStorageItem(DEVICE_ID_KEY);
  const tokenItem = createSecureStorageItem(SESSION_TOKEN_KEY);

  const userId = createMemo(() => nonEmpty(userItem.value()));
  const deviceId = createMemo(() => nonEmpty(deviceItem.value()));
  const sessionToken = createMemo(() => nonEmpty(tokenItem.value()));
  const value: LocalIdentityValue = {
    userId,
    deviceId,
    sessionToken,
  };
  createSteadyEffect(
    () => ({ user: userId(), device: deviceId() }),
    (bound) => {
      setBrowserLocalIdentity(bound.user, bound.device);
    }
  );
  useBugReportAccount();
  return (
    <LocalIdentityContext value={value}>{props.children}</LocalIdentityContext>
  );
}

export function useLocalIdentity(): LocalIdentityValue {
  return useContext(LocalIdentityContext);
}
