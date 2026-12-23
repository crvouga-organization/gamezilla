import { type Accessor, createMemo } from 'solid-js';
import { useCurrentSpaceIds } from './use-current-space-ids';

export function useCurrentSpaceCount(): {
  readonly count: Accessor<number>;
  readonly isLoading: Accessor<boolean>;
} {
  const current = useCurrentSpaceIds();
  const count = createMemo(() => current.entries().length);
  return {
    count,
    isLoading: current.isLoading,
  };
}
