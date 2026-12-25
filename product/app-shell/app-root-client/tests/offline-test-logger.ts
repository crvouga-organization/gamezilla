import { createLogger, type Logger } from '@platform/logger-shared/logger';

export const silentOfflineLogger: Logger = createLogger({
  name: 'offline-network',
  level: 'silent',
  now: () => 0,
});
