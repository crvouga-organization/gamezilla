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

export function inspectedGame() {
  return [
    '<html><head></head><body><div><div><div><h1>Connect Four</h1></div>',
    '<div data-testid="game-session-content">',
    '  <section data-testid="game-session-black"><span data-testid="game-session-black-person"><span>MayaK</span></span></section>',
    '  <div role="group" aria-label="Connect Four board, seven columns and six rows" data-testid="game-session-board">',
    '    <p data-testid="game-session-board-prompt">Pick a column to drop your disc</p>',
    '    <button type="button" data-testid="game-session-board-column-1" aria-label="Column 1, 0 of 6 occupied" aria-disabled="false"></button>',
    '    <button type="button" data-testid="game-session-board-column-2" aria-label="Column 2, 1 of 6 occupied" aria-disabled="false"></button>',
    '    <button type="button" data-testid="game-session-board-column-3" aria-label="Column 3, 2 of 6 occupied" aria-disabled="false"></button>',
    '    <button type="button" data-testid="game-session-board-column-4" aria-label="Column 4, 3 of 6 occupied" aria-disabled="false"></button>',
    '  </div>',
    '  <section data-testid="game-session-white"><span data-testid="game-session-white-person"><span>Tobi_plays</span></span></section>',
    '  <button data-testid="game-session-commands" type="button"><p>Game menu</p></button>',
    '</div></div></div></body></html>',
  ].join('\n');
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
