import { AppFrame } from '@pkgs/ui-root-client-ts/app-frame';
import { StaticAppRouterProvider } from '@pkgs/ui-root-client-ts/app-router';
import { DismissibleBannerPortalProvider } from '@pkgs/ui-root-client-ts/dismissible-top-banner';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export { SettledConnection } from '@pkgs/ui-root-client-ts/status-icon-slot';
export {
  advanceStoryTime,
  outlastLoadingDelay,
} from '@pkgs/ui-root-client-ts/story-time';

function AccountContext(props: { children: JSX.Element }): JSX.Element {
  return (
    <StackVertical minHeight="screen" align="end" paddingX="md" paddingTop="sm">
      {props.children}
    </StackVertical>
  );
}
export function ExampleContext(
  props: { children: JSX.Element } & (
    | { subject: 'account' | 'launch' | 'notifications' | 'workspace' }
    | { subject: 'destination'; navigate: (href: unknown) => void }
  )
): JSX.Element {
  return (
    <Switch fallback={<AccountContext>{props.children}</AccountContext>}>
      <Match when={props.subject === 'launch'}>
        <StackVertical minHeight="screen">{props.children}</StackVertical>
      </Match>
      <Match when={props.subject === 'workspace'}>
        <AppFrame>
          <StackVertical grow>
            <StackVertical grow>{null}</StackVertical>
            {props.children}
          </StackVertical>
        </AppFrame>
      </Match>
      <Match when={props.subject === 'notifications'}>
        <DismissibleBannerPortalProvider>
          {props.children}
        </DismissibleBannerPortalProvider>
      </Match>
      <Match when={props.subject === 'destination' && props}>
        {(route) => (
          <StaticAppRouterProvider
            router={{
              push: (href) => route().navigate(href),
              replace: () => undefined,
              back: () => undefined,
              canGoBack: () => false,
            }}
          >
            <AccountContext>{props.children}</AccountContext>
          </StaticAppRouterProvider>
        )}
      </Match>
    </Switch>
  );
}
