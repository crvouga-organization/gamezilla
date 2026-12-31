import type { ClientEnv } from '@product/app-env-client/client-env';

const ADDRESS_SELECTED_MS = 500;
const COMPANY_AWAITED_MS = 20_000;

export type SpaceDoorbellEnv = Pick<
  ClientEnv,
  'timers' | 'lifecycle' | 'serverDemand' | 'windowFocus' | 'doorbells'
>;

export type SpaceDoorbellDemand = NonNullable<SpaceDoorbellEnv['serverDemand']>;

export type SpaceDoorbell = {
  readonly listen: () => void;
  readonly stop: () => void;
};

export type CompanyAwaitedOptions = {
  readonly includeIdleTimeout?: boolean | undefined;
};

export function spaceDoor(spaceId: string): string {
  return `space:${spaceId}`;
}

export function createSpaceDoorbell(
  env: SpaceDoorbellEnv,
  spaceId: string,
  demand: SpaceDoorbellDemand | undefined = env.serverDemand
): SpaceDoorbell {
  const { doorbells } = env;
  if (doorbells === undefined || demand === undefined)
    return { listen: () => undefined, stop: () => undefined };
  let stopListening: (() => void) | null = null;
  const hangUp = (): void => {
    stopListening?.();
    stopListening = null;
  };
  const forgetNeed = demand.onNeeded(hangUp);
  return {
    listen() {
      if (demand.isNeeded()) return;
      stopListening ??= doorbells.listen(spaceDoor(spaceId), () =>
        demand.need('visitor')
      );
    },
    stop() {
      forgetNeed();
      hangUp();
    },
  };
}

function onceShownFor(
  env: SpaceDoorbellEnv,
  delayMs: number,
  notice: () => void
): () => void {
  const timer = env.timers.setTimeout(() => {
    if (env.lifecycle.isForeground()) notice();
  }, delayMs);
  return () => env.timers.clearTimeout(timer);
}

export function whenAddressSelected(
  env: SpaceDoorbellEnv,
  notice: () => void
): () => void {
  if (env.windowFocus === undefined) return () => undefined;
  let forget = (): void => undefined;
  const stop = env.windowFocus.subscribe((focused) => {
    forget();
    forget = focused
      ? () => undefined
      : onceShownFor(env, ADDRESS_SELECTED_MS, notice);
  });
  return () => {
    stop();
    forget();
  };
}

export function whenCompanyAwaited(
  env: SpaceDoorbellEnv,
  notice: () => void,
  options?: CompanyAwaitedOptions
): () => void {
  const forget =
    options?.includeIdleTimeout === false
      ? () => undefined
      : onceShownFor(env, COMPANY_AWAITED_MS, notice);
  const stop = env.lifecycle.subscribe((event) => {
    if (event === 'background') notice();
  });
  return () => {
    forget();
    stop();
  };
}
