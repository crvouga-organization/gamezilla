import type { ObjectStore } from '@platform/object-store-shared/interface';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';

const ObjectStoreContext = defineContext<ObjectStore>('ObjectStore');

export type ObjectStoreProviderProps = ParentProps<{
  readonly value: ObjectStore;
}>;

export const ObjectStoreProvider: (
  props: ObjectStoreProviderProps
) => JSX.Element = ObjectStoreContext.Provider;

export function useObjectStore(): ObjectStore {
  return ObjectStoreContext.use();
}
