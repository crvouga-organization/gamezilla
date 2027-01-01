import { defineContext } from '@platform/solid-context-client/define-context';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import { compactGeneratedId } from '@platform/uuid-shared/uuid';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';

type IdContextValue = {
  readonly createId: CreateId;
  readonly random: Random;
};

const IdContext = defineContext<IdContextValue>('Id');

export type IdProviderProps = ParentProps<IdContextValue>;

/**
 * Injects {@link CreateId} + {@link Random} for the Solid tree.
 * Both are required — construct at a composition root.
 */
export function IdProvider(props: IdProviderProps): JSX.Element {
  return (
    <IdContext.Provider value={props}>{props.children}</IdContext.Provider>
  );
}

export function useCreateId(): CreateId {
  return IdContext.use().createId;
}

export function useCreateCompactId(): CreateId {
  const createId = useCreateId();
  return () => compactGeneratedId(createId());
}

export function useRandom(): Random {
  return IdContext.use().random;
}

export function useOptionalRandom(): Random | undefined {
  return IdContext.useOptional()?.random;
}
