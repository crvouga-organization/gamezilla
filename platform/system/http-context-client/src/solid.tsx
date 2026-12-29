import type {
  OriginAvailability,
  OriginAvailabilitySnapshot,
} from '@platform/http-client-shared/origin-availability';
import { createAlwaysAvailableOrigin } from '@platform/http-client-shared/origin-availability';
import type { HttpClient } from '@platform/http-client-shared/types';
import { defineContext } from '@platform/solid-context-client/define-context';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import type { JSX } from '@solidjs/web';
import type { Accessor, ParentProps } from 'solid-js';

const HttpClientContext = defineContext<HttpClient>('HttpClient');

export type HttpClientProviderProps = ParentProps<{
  readonly value: HttpClient;
}>;

export const HttpClientProvider: (
  props: HttpClientProviderProps
) => JSX.Element = HttpClientContext.Provider;

export function useHttpClient(): HttpClient {
  return HttpClientContext.use();
}

const OriginAvailabilityContext =
  defineContext<OriginAvailability>('OriginAvailability');

const alwaysAvailable = createAlwaysAvailableOrigin();

export type OriginAvailabilityProviderProps = ParentProps<{
  readonly value: OriginAvailability;
}>;

export const OriginAvailabilityProvider: (
  props: OriginAvailabilityProviderProps
) => JSX.Element = OriginAvailabilityContext.Provider;

export function useOptionalOriginAvailability():
  | OriginAvailability
  | undefined {
  return OriginAvailabilityContext.useOptional();
}

export function useOriginAvailability(): OriginAvailability {
  return OriginAvailabilityContext.use();
}

export function createOriginAvailabilitySnapshot(): Accessor<OriginAvailabilitySnapshot> {
  const availability =
    OriginAvailabilityContext.useOptional() ?? alwaysAvailable;
  return createSubscriptionSignal(availability);
}

export function mayAnswer(origin: OriginAvailabilitySnapshot): boolean {
  return origin.phase === 'available' || origin.notAskedYet === true;
}
