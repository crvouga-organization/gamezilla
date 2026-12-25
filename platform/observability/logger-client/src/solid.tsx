import type { Logger } from '@platform/logger-shared/logger';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';

const LoggerContext = defineContext<Logger>('Logger');

export type LoggerProviderProps = ParentProps<{ readonly value: Logger }>;

export const LoggerProvider: (props: LoggerProviderProps) => JSX.Element =
  LoggerContext.Provider;

export function useLogger(namespace: string): Logger {
  return LoggerContext.use().child({ namespace });
}
