import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { Journey } from '@platform/ui-semantic-client/semantic-page';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { contentExampleAuth } from './content-example-auth';

export function ContentExampleHost(props: {
  children: JSX.Element;
}): JSX.Element {
  const Router = createRouter({
    routes: [{ path: '*', component: () => props.children }],
    history: memoryHistory(),
  });
  return (
    <LoggerProvider value={createNoopLogger()}>
      <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
        <AuthClientProvider port={contentExampleAuth()}>
          <Router>
            {(route) => (
              <Journey history="local">
                <AuthModalsProvider>{route.children}</AuthModalsProvider>
              </Journey>
            )}
          </Router>
        </AuthClientProvider>
      </ConfigServiceProvider>
    </LoggerProvider>
  );
}
