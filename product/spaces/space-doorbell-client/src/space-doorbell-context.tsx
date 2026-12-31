import { createSteadyEffect } from '@platform/clock-client/steady';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, createMemo, useContext } from 'solid-js';
import {
  createSpaceDoorbell,
  type SpaceDoorbell,
  type SpaceDoorbellDemand,
  whenAddressSelected,
  whenCompanyAwaited,
} from './space-doorbell';

type DoorbellContextValue = {
  readonly doorbell: Accessor<SpaceDoorbell | null>;
  readonly includeIdleTimeout: Accessor<boolean>;
};

const SpaceDoorbellContext = createContext<DoorbellContextValue | null>(null);

function useOwnDoorbell(args: {
  readonly spaceId: Accessor<string>;
  readonly demand: Accessor<SpaceDoorbellDemand | undefined>;
}): Accessor<SpaceDoorbell | null> {
  const env = useOptionalClientEnv();
  const doorbell = createMemo<SpaceDoorbell | null>(() => {
    if (env === undefined) return null;
    return createSpaceDoorbell(env, args.spaceId(), args.demand());
  });
  createSteadyEffect(doorbell, (current) => {
    if (env === undefined || current === null) return;
    const stopAddress = whenAddressSelected(env, current.listen);
    return () => {
      stopAddress();
      current.stop();
    };
  });
  return doorbell;
}

export function SpaceDoorbellProvider(props: {
  readonly spaceId: string;
  readonly demand?: SpaceDoorbellDemand | undefined;
  readonly includeIdleTimeout?: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const doorbell = useOwnDoorbell({
    spaceId: () => props.spaceId,
    demand: () => props.demand,
  });
  const includeIdleTimeout = (): boolean => props.includeIdleTimeout !== false;
  return (
    <SpaceDoorbellContext value={{ doorbell, includeIdleTimeout }}>
      {props.children}
    </SpaceDoorbellContext>
  );
}

export function useDoorbellWhenCompanyAwaited(atMenu: Accessor<boolean>): void {
  const env = useOptionalClientEnv();
  const ctx = useContext(SpaceDoorbellContext);
  createSteadyEffect(
    () => {
      const doorbell = ctx?.doorbell() ?? null;
      return atMenu() && env !== undefined && doorbell !== null
        ? {
            doorbell,
            includeIdleTimeout: ctx?.includeIdleTimeout() ?? true,
          }
        : null;
    },
    (active) =>
      env !== undefined && active !== null
        ? whenCompanyAwaited(env, active.doorbell.listen, {
            includeIdleTimeout: active.includeIdleTimeout,
          })
        : undefined
  );
}
