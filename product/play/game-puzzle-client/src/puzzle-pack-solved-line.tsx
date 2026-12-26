import { t } from '@lingui/core/macro';

export function packSolvedLine(solved: number, total: number): string {
  return t`${solved} of ${total} solved`;
}
