import { isDeferredDownloadError } from '@platform/async-shared/deferred';

export function crashRecovery(error: Error): 'reload' | 'retry' {
  return isDeferredDownloadError(error) ? 'reload' : 'retry';
}
