import type { ContentRules } from '@platform/sync-engine-shared/mutations-types';

export const UNRESTRICTED_CONTENT: ContentRules = {
  checkWrite: () => ({ allowed: true }),
};
