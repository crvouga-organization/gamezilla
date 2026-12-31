import type { Decision } from '@platform/policy-shared/decision';
import type { Accessor } from 'solid-js';

import { createSlot } from './slot';

export type HostingInvite = {
  readonly decision: Accessor<Decision | null>;
  readonly offer: (decision: Decision) => void;
  readonly note: (decision: Decision) => void;
  readonly clear: () => void;
};

const invites = createSlot<HostingInvite>({
  decision: () => null,
  offer: () => undefined,
  note: () => undefined,
  clear: () => undefined,
});

export const HostingInviteSlot = invites.Slot;

export const useHostingInvite = invites.useOffer;
