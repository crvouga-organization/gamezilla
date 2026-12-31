import { t } from '@lingui/core/macro';
import { useQuotaShown } from '@product/permissions-client/use-can';
import { usePermissions } from '@product/permissions-client/use-permissions';
import { createMemo } from 'solid-js';

export function usePuzzleAllowance() {
  const shown = useQuotaShown(usePermissions(), 'puzzle.rated.solve');
  const remaining = createMemo(() => shown().remaining);
  const label = () =>
    remaining() === null ? '' : t`${remaining()} rated puzzles remaining today`;
  return { remaining, label };
}
