import { type Component, createContext, useContext } from 'solid-js';

export const DeviceNoticesSlot = createContext<Component>(() => null);

export function useDeviceNotices(): Component {
  return useContext(DeviceNoticesSlot);
}
