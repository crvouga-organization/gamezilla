import { AppFrame } from '@platform/ui-client/app-frame';
import { StaticAppRouterProvider } from '@platform/ui-client/app-router';
import { DismissibleBannerPortalProvider } from '@platform/ui-client/dismissible-top-banner';
import { StackVertical } from '@platform/ui-client/stack';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export { SettledConnection } from '@platform/ui-client/status-icon-slot';
export {
  advanceStoryTime,
  outlastLoadingDelay,
} from '@platform/ui-client/story-time';

export function themeBannerPalette(banner: Element): string | null {
  return banner.getAttribute('data-theme-banner');
}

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

const colors = {
  Board: 'steelblue',
  Lobby: 'slateblue',
  Settings: 'seagreen',
  Profile: 'sienna',
} as const;
export function screenCapture(subject: keyof typeof colors) {
  return picture(colors[subject], subject);
}
const picture = (fill: string, label: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${fill}"/><text x="48" y="54" font-size="14" text-anchor="middle" fill="white">${label}</text></svg>`
  )}`;
