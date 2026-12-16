import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { useLogger } from '@pkgs/logger-client-ts/solid';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useBrowserOpening } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { createEffect } from 'solid-js';

const ENSURE_DEVICE_ENTITY = deferredModule(
  () => import('@libs/auth-client-ts/ensure-device-entity')
);

export function DeviceEntityBootstrap(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const client = useMutationClient();
  const log = useLogger('device-bootstrap');
  const opening = useBrowserOpening();
  const dbReady = useLocalDbReady();
  let started = false;
  createEffect(dbReady, (ready) => {
    if (!ready || started) return;
    started = true;
    const run = (): void => {
      void ENSURE_DEVICE_ENTITY.load()
        .then(({ EnsureDeviceEntity }) => new EnsureDeviceEntity(client).run())
        .catch((error: unknown) => {
          log.warn('device bootstrap failed', { error: String(error) });
        });
    };
    if (opening === null) run();
    else opening.afterReveal(run);
  });
  return <>{props.children}</>;
}
