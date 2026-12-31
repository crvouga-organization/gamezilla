import type { Component } from 'solid-js';

import { createSlot } from './slot';

const notices = createSlot<Component>(() => null);

export const DeviceNoticesSlot = notices.Slot;

export const useDeviceNotices = notices.useOffer;

export type VisibleTurn = {
  readonly gameId: string;
  readonly revision: number;
};

const visibleTurn = createSlot<Component<VisibleTurn>>(() => null);

export const VisibleTurnSlot = visibleTurn.Slot;

export const useVisibleTurn = visibleTurn.useOffer;
