import { defineContext } from '@platform/solid-context-client/define-context';
import type { Accessor } from 'solid-js';

export type UsePasskeyLabel = (playerId: Accessor<string>) => Accessor<string>;

const PasskeyLabelContext = defineContext<UsePasskeyLabel>('PasskeyLabel');

export const PasskeyLabelProvider = PasskeyLabelContext.Provider;

export function usePasskeyLabel(playerId: Accessor<string>): Accessor<string> {
  const read = PasskeyLabelContext.useOptional();
  return read === undefined ? () => '' : read(playerId);
}
