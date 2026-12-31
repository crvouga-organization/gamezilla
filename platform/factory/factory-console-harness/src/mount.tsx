import type { ConsoleHost } from '@platform/factory-console-shared/console-ports';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FactoryConsole } from './factory-console';
import { browserClipboard } from './wall-browser-clipboard';
import { browserSend, sessionTokens } from './wall-browser-http';
import { browserClock, browserTimers } from './wall-browser-time';

export type MountOptions = {
  readonly apiBase?: string;
  readonly title?: string;
  readonly tokenKey?: string;
  readonly host?: Partial<ConsoleHost>;
};

function browserHost(tokenKey = 'factory-console-token'): ConsoleHost {
  return {
    send: browserSend,
    tokens: sessionTokens(tokenKey),
    clock: browserClock,
    timers: browserTimers,
    clipboard: browserClipboard,
  };
}

export function mountFactoryConsole(
  element: Element,
  options: MountOptions = {}
): () => void {
  const host = { ...browserHost(options.tokenKey), ...options.host };
  const root = createRoot(element);
  root.render(
    <StrictMode>
      <FactoryConsole
        host={host}
        {...(options.apiBase === undefined ? {} : { apiBase: options.apiBase })}
        {...(options.title === undefined ? {} : { title: options.title })}
      />
    </StrictMode>
  );
  return () => root.unmount();
}
