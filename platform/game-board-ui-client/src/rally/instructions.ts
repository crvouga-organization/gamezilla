import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { sharedInstruction } from '../paddle-court/policy';

export function usePaddleGuidance(shared: () => boolean) {
  const mode = useLayoutMode();
  return () => sharedInstruction(shared() ? 'shared' : 'independent', mode());
}
