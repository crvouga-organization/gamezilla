import { type Accessor, createContext, useContext } from 'solid-js';
import type { PushSwitch } from './push-switch';

export const PushSwitchContext = createContext<Accessor<PushSwitch | null>>(
  () => null
);

export function usePushSwitch(): Accessor<PushSwitch | null> {
  return useContext(PushSwitchContext);
}
