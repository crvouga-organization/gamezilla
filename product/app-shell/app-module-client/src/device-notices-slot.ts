import type { Component } from 'solid-js';

import { createSlot } from './slot';

const notices = createSlot<Component>(() => null);

export const DeviceNoticesSlot = notices.Slot;

export const useDeviceNotices = notices.useOffer;
