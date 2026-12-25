import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { sharedInstruction } from '../paddle-court/policy';

export function usePaddleGuidance(shared: () => boolean) {
  const mode = useLayoutMode();
  return () => sharedInstruction(shared() ? 'shared' : 'independent', mode());
}
