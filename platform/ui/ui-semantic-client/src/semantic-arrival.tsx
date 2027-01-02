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

/** The screen is not finished while `waiting`: a choice is still being made for the person. */
export const useStillArriving = useArrivalHold;

/** This wait has replaced the whole screen, so the next one arrives afresh. */
export const useArrivesAgain = useCoverAgain;
