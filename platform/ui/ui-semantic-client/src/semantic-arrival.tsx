import {
  SteadyArrival,
  useArrivalHold,
  useCoverAgain,
} from '@platform/ui-client/steady-arrival';
import type { JSX } from '@solidjs/web';

/** A screen whose steps load out of sight, shown once it is finished. */
export function Arrival(props: { children: JSX.Element }): JSX.Element {
  return <SteadyArrival>{props.children}</SteadyArrival>;
}

export const useStillArriving = useArrivalHold;

export const useArrivesAgain = useCoverAgain;
