import { createSteadyEffect } from '@platform/clock-client/steady';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import {
  createSpaceDoorbell,
  type SpaceDoorbell,
  whenAddressSelected,
  whenCompanyAwaited,
} from './space-doorbell';

const SpaceDoorbellContext = createContext<SpaceDoorbell | null>(null);

function useOwnDoorbell(spaceId: string): SpaceDoorbell | null {
  const env = useOptionalClientEnv();
  if (env === undefined) return null;
  const doorbell = createSpaceDoorbell(env, spaceId);
  onCleanup(whenAddressSelected(env, doorbell.listen));
  onCleanup(doorbell.stop);
  return doorbell;
}

export function SpaceDoorbellProvider(props: {
  readonly spaceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const doorbell = useOwnDoorbell(untrack(() => props.spaceId));
  return (
    <SpaceDoorbellContext value={doorbell}>
      {props.children}
    </SpaceDoorbellContext>
  );
}

export function useDoorbellWhenCompanyAwaited(atMenu: Accessor<boolean>): void {
  const env = useOptionalClientEnv();
  const doorbell = useContext(SpaceDoorbellContext);
  createSteadyEffect(atMenu, (waiting) =>
    waiting && env !== undefined && doorbell !== null
      ? whenCompanyAwaited(env, doorbell.listen)
      : undefined
  );
}
