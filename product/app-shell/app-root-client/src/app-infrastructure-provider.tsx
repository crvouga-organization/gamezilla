import { useClientEnv } from '@product/app-env-client/client-env-context';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import {
  AppLifecycleProvider,
  ClipboardProvider,
} from '@platform/device-client/solid';
import { OriginAvailabilityProvider } from '@platform/http-context-client/solid';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createLogger } from '@platform/logger-shared/logger';
import {
  SecureStorageProvider,
  SecureStorageStoreProvider,
} from '@platform/secure-storage-client/solid';
import type { JSX } from '@solidjs/web';
import { originAvailabilityFor } from './origin-availability-for-env';

export function AppInfrastructureProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const logger = createLogger({ name: 'client', now: env.clock.now });
  return (
    <SecureStorageProvider value={env.secureStorage.storage}>
      <SecureStorageStoreProvider value={env.secureStorage}>
        <LoggerProvider value={logger}>
          <ConfigServiceProvider value={{ getApiUrl: () => env.serverUrl }}>
            <OriginAvailabilityProvider value={originAvailabilityFor(env)}>
              <ClipboardProvider value={env.clipboard}>
                <AppLifecycleProvider value={env.lifecycle}>
                  {props.children}
                </AppLifecycleProvider>
              </ClipboardProvider>
            </OriginAvailabilityProvider>
          </ConfigServiceProvider>
        </LoggerProvider>
      </SecureStorageStoreProvider>
    </SecureStorageProvider>
  );
}
