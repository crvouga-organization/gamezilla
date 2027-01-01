import { FreshLandingShell } from '@product/app-root-client/fresh-landing-shell';
import { SpacesScreenView } from '@product/spaces-client/spaces-screen-view';
import type { JSX } from '@solidjs/web';
import { APP_SUB_CLIENTS } from './app-sub-clients';

const NOOP_START = (): Promise<void> => Promise.resolve();
const NOOP_PRESS = (): void => undefined;

/** Build-time fresh-visit `/` home screen rendered from the real components. */
export function FreshLandingHome(props: {
  readonly viewport?:
    | { readonly width: number; readonly height: number }
    | undefined;
}): JSX.Element {
  return (
    <FreshLandingShell
      subs={APP_SUB_CLIENTS}
      viewport={props.viewport}
      home={() => (
        <SpacesScreenView
          status="ready"
          hostedCount={0}
          spaces={[]}
          filter="active"
          renderGames={() => null}
          showDiscover
          onStartSpace={NOOP_START}
          onOpenSpace={NOOP_PRESS}
          onPlayNow={NOOP_PRESS}
        />
      )}
    />
  );
}
