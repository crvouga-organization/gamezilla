import { isUuid } from '@platform/uuid-shared/uuid';

export function isSpaceLinkPath(path: string): boolean {
  return path.startsWith('/space/') && isUuid(path.slice('/space/'.length));
}
